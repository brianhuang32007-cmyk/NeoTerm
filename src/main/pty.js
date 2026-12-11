// Owns every shell process. Output is batched before it crosses to the window,
// and a shell that floods output is paused until the window catches up.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pty from 'node-pty';
import { processName } from '../shared/defaults.js';

const FLUSH_MS = 4;
const FLUSH_BYTES = 128 * 1024;
const PAUSE_ABOVE = 600 * 1024; // characters sent but not yet drawn
const RESUME_BELOW = 150 * 1024;
const PROCESS_POLL_MS = 1200;

export function expandHome(p) {
  if (!p) return os.homedir();
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function isDirectory(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function defaultShell() {
  if (process.platform === 'win32') return process.env.COMSPEC || 'powershell.exe';
  let shell = process.env.SHELL;
  if (!shell) {
    try {
      shell = os.userInfo().shell;
    } catch {
      shell = null;
    }
  }
  return shell || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
}

function splitArgs(text) {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] ?? m[3]);
  return out;
}

/**
 * A tab's GitHub repo link, checked and tidied, or { error }. "github.com/a/b"
 * gains https://. Only plain URL characters get through, because the value is
 * written into a shell file and handed to git.
 */
export function normalizeRepo(input) {
  let url = String(input ?? '').trim();
  if (!url) return { url: null };
  if (/^(www\.)?github\.com\//i.test(url)) url = `https://${url.replace(/^www\./i, '')}`;
  const https = /^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/[A-Za-z0-9._~\/-]+$/;
  const ssh = /^git@[A-Za-z0-9.-]+:[A-Za-z0-9._~\/-]+$/;
  if ((!https.test(url) && !ssh.test(url)) || url.includes('..')) {
    return { error: 'That isn’t a repository link. Use one like https://github.com/owner/repo' };
  }
  return { url: url.replace(/\/+$/, '') };
}

/**
 * Environment that makes a plain `git push` go to `url`: a remote named
 * "neoterm" for this shell only, set as the default place to push, pushing
 * the current branch to the branch of the same name there (push.default
 * current, so a branch with no upstream, or one tracking origin, still goes
 * to the tab's repo). Nothing is written to the project's git config, and
 * `git push origin` and every other remote work as usual. (git reads config
 * from GIT_CONFIG_COUNT/KEY_n/VALUE_n, since 2.31.)
 */
export function pushTargetEnv(url) {
  return {
    GIT_CONFIG_COUNT: '3',
    GIT_CONFIG_KEY_0: 'remote.neoterm.url',
    GIT_CONFIG_VALUE_0: url,
    GIT_CONFIG_KEY_1: 'remote.pushDefault',
    GIT_CONFIG_VALUE_1: 'neoterm',
    GIT_CONFIG_KEY_2: 'push.default',
    GIT_CONFIG_VALUE_2: 'current',
  };
}

const PUSH_KEYS = Object.keys(pushTargetEnv(''));

export class PtyManager {
  /**
   * @param {{ integrationDir: string, appVersion: string, locale: string, isPackaged: boolean }} options
   */
  constructor(options) {
    this.options = options;
    this.sessions = new Map();
    this.nextId = 1;
  }

  /** Per-shell files the zsh integration picks up (see setRepo). */
  tabEnvFile(id) {
    const dir = this.options.tabEnvDir;
    return dir ? path.join(dir, `${process.pid}-${id}.zsh`) : null;
  }

  removeTabEnv(id) {
    const file = this.tabEnvFile(id);
    if (file) fs.rm(file, { force: true }, () => {});
  }

  /**
   * Point a running shell's `git push` at a repo (or stop, with url null).
   * Its environment can't be changed from outside, so this leaves a file the
   * zsh integration sources, then deletes, before the next command runs.
   */
  setRepo(id, url) {
    const session = this.sessions.get(id);
    const file = this.tabEnvFile(id);
    if (!session || session.exited || !file) return false;
    const quote = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
    const lines = url
      ? Object.entries(pushTargetEnv(url)).map(([k, v]) => `export ${k}=${quote(v)}`)
      : [`unset ${PUSH_KEYS.join(' ')}`];
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
      return true;
    } catch {
      return false;
    }
  }

  buildEnv(config, shellName, { repo = null, tabEnvFile = null } = {}) {
    const env = { ...process.env };
    // Don't leak how NeoTerm itself was launched into the user's shell.
    for (const key of Object.keys(env)) {
      if (/^(npm_|NEOTERM_|ELECTRON_|CLAUDE_CODE_)/.test(key)) delete env[key];
    }
    for (const key of ['INIT_CWD', 'CLAUDECODE', 'TERM_SESSION_ID', 'ITERM_SESSION_ID', 'TMUX', 'TMUX_PANE', 'STY']) {
      delete env[key];
    }
    if (env.PATH) {
      env.PATH = env.PATH.split(path.delimiter).filter((p) => !p.includes(`node_modules${path.sep}.bin`)).join(path.delimiter);
    }
    env.TERM = 'xterm-256color';
    env.COLORTERM = 'truecolor';
    env.TERM_PROGRAM = 'NeoTerm';
    env.TERM_PROGRAM_VERSION = this.options.appVersion;
    if (!env.LANG && !env.LC_ALL) env.LANG = `${(this.options.locale || 'en-US').replace('-', '_')}.UTF-8`;

    if (config.shell.integration && shellName === 'zsh') {
      const dir = path.join(this.options.integrationDir, 'zsh');
      if (process.env.ZDOTDIR) env.NEOTERM_ORIG_ZDOTDIR = process.env.ZDOTDIR;
      env.ZDOTDIR = dir;
      env.NEOTERM_INTEGRATION_DIR = dir;
      if (config.shell.prompt) env.NEOTERM_PROMPT = '1';
    }
    // A tab's push target (tab settings): new shells get it straight away;
    // running zsh shells pick up changes through the file setRepo writes.
    for (const key of PUSH_KEYS) delete env[key];
    if (repo) Object.assign(env, pushTargetEnv(repo));
    if (tabEnvFile) env.NEOTERM_TAB_ENV = tabEnvFile;
    for (const [key, value] of Object.entries(config.shell.env || {})) {
      if (value === null || value === false) delete env[key];
      else env[key] = String(value);
    }
    return env;
  }

  /** Start a shell for a window. Returns { id, pid, shell } or { error }. */
  create(webContents, config, { cols, rows, cwd, repo } = {}) {
    // An empty setting means your login shell. (expandHome('') is your home
    // folder, so it must not see the empty case: that would try to run a folder.)
    const program = config.shell.program.trim();
    const shell = program ? expandHome(program) : defaultShell();
    const shellName = processName(shell);
    const args = config.shell.args.trim()
      ? splitArgs(config.shell.args)
      : ['zsh', 'bash', 'fish', 'ksh', 'tcsh', 'csh'].includes(shellName) ? ['-l'] : [];

    let dir = cwd && isDirectory(cwd) ? cwd : expandHome(config.shell.startIn);
    if (!isDirectory(dir)) dir = os.homedir();

    let proc;
    try {
      proc = pty.spawn(shell, args, {
        name: 'xterm-256color',
        cols: Math.max(2, cols | 0) || 80,
        rows: Math.max(1, rows | 0) || 24,
        cwd: dir,
        env: this.buildEnv(config, shellName, {
          repo: normalizeRepo(repo).url || null,
          tabEnvFile: this.tabEnvFile(this.nextId),
        }),
      });
    } catch (err) {
      return { error: `Couldn't start ${shell}: ${err.message}` };
    }

    const id = this.nextId++;
    const session = {
      id, proc, webContents, shell, shellName, buffer: [], bufferSize: 0, flushTimer: null,
      unacked: 0, paused: false, lastProcess: shellName, poll: null, exited: false,
      held: false, // true while moving to another window: output waits in the buffer
    };
    this.sessions.set(id, session);

    // The window can change: a tab dragged out moves its shells to a new one.
    const send = (channel, ...payload) => {
      const wc = session.webContents;
      if (wc && !wc.isDestroyed()) wc.send(channel, id, ...payload);
    };
    session.send = send;
    const flush = () => {
      clearTimeout(session.flushTimer);
      session.flushTimer = null;
      if (!session.bufferSize || session.held) return;
      const data = session.buffer.join('');
      session.buffer = [];
      session.bufferSize = 0;
      session.unacked += data.length;
      if (!session.paused && session.unacked > PAUSE_ABOVE) {
        session.paused = true;
        proc.pause();
      }
      send('pty:data', data);
    };
    session.flush = flush;

    proc.onData((data) => {
      session.buffer.push(data);
      session.bufferSize += data.length;
      if (session.bufferSize >= FLUSH_BYTES) flush();
      else if (!session.flushTimer) session.flushTimer = setTimeout(flush, FLUSH_MS);
    });

    proc.onExit(({ exitCode, signal }) => {
      session.exited = true;
      clearInterval(session.poll);
      if (session.held) {
        // Tell the window that adopts it.
        session.pendingExit = { exitCode, signal };
        return;
      }
      flush();
      send('pty:exit', { exitCode, signal });
      this.sessions.delete(id);
      this.removeTabEnv(id);
    });

    session.poll = setInterval(() => {
      const name = this.foregroundProcess(id);
      if (session.held) return;
      if (name && name !== session.lastProcess) {
        session.lastProcess = name;
        send('pty:process', name);
      }
    }, PROCESS_POLL_MS);

    return { id, pid: proc.pid, shell, shellName, cwd: dir };
  }

  write(id, data) {
    const s = this.sessions.get(id);
    if (s && !s.exited) s.proc.write(data);
  }

  resize(id, cols, rows) {
    const s = this.sessions.get(id);
    if (!s || s.exited) return;
    try {
      s.proc.resize(Math.max(2, cols | 0), Math.max(1, rows | 0));
    } catch {
      // The shell exited between the check and the call.
    }
  }

  /** The window has drawn `count` more characters. */
  ack(id, count) {
    const s = this.sessions.get(id);
    if (!s) return;
    s.unacked = Math.max(0, s.unacked - count);
    if (s.paused && s.unacked < RESUME_BELOW) {
      s.paused = false;
      if (!s.exited) s.proc.resume();
    }
  }

  kill(id) {
    const s = this.sessions.get(id);
    if (!s) return;
    clearInterval(s.poll);
    clearTimeout(s.flushTimer);
    clearTimeout(s.holdTimer);
    this.sessions.delete(id);
    this.removeTabEnv(id);
    try {
      s.proc.kill();
    } catch {
      // Already gone.
    }
  }

  /**
   * Park shells that are moving to another window (a tab dragged out): their
   * output waits in the buffer until that window adopts them. Shells nobody
   * adopts within 20 s are stopped, so none run on unseen.
   */
  hold(ids, webContents) {
    const held = [];
    for (const id of ids) {
      const s = this.sessions.get(id);
      if (!s || s.webContents !== webContents) continue;
      s.held = true;
      s.webContents = null;
      clearTimeout(s.holdTimer);
      s.holdTimer = setTimeout(() => {
        if (s.held) this.kill(id);
      }, 20000);
      held.push(id);
    }
    return held;
  }

  /** A window takes over a parked shell; buffered output follows. */
  adopt(id, webContents) {
    const s = this.sessions.get(id);
    if (!s || !s.held) return null;
    clearTimeout(s.holdTimer);
    s.held = false;
    s.webContents = webContents;
    s.unacked = 0;
    if (s.paused) {
      s.paused = false;
      s.proc.resume();
    }
    s.flush();
    if (s.pendingExit) {
      s.send('pty:exit', s.pendingExit);
      this.sessions.delete(id);
      this.removeTabEnv(id);
    }
    return { id, shellName: s.shellName, process: s.lastProcess, exited: Boolean(s.pendingExit) };
  }

  killForWebContents(webContents) {
    for (const s of [...this.sessions.values()]) {
      if (s.webContents === webContents) this.kill(s.id);
    }
  }

  killAll() {
    for (const id of [...this.sessions.keys()]) this.kill(id);
  }

  foregroundProcess(id) {
    const s = this.sessions.get(id);
    if (!s || s.exited) return null;
    try {
      return processName(s.proc.process);
    } catch {
      return null;
    }
  }

  /** Programs still running in a window's terminals, other than the shells. */
  busyProcesses(webContents) {
    const names = [];
    for (const s of this.sessions.values()) {
      if (s.webContents !== webContents) continue;
      const name = this.foregroundProcess(s.id);
      if (name && name !== s.shellName) names.push(name);
    }
    return names;
  }

  /** Working directory of the shell, for shells that don't report it themselves. */
  cwd(id) {
    const s = this.sessions.get(id);
    if (!s || s.exited || process.platform === 'win32') return Promise.resolve(null);
    return new Promise((resolve) => {
      execFile('lsof', ['-a', '-d', 'cwd', '-p', String(s.proc.pid), '-Fn'], { timeout: 1500 }, (err, stdout) => {
        if (err) return resolve(null);
        const line = stdout.split('\n').find((l) => l.startsWith('n'));
        resolve(line ? line.slice(1) : null);
      });
    });
  }
}
