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

export class PtyManager {
  /**
   * @param {{ integrationDir: string, appVersion: string, locale: string, isPackaged: boolean }} options
   */
  constructor(options) {
    this.options = options;
    this.sessions = new Map();
    this.nextId = 1;
  }

  buildEnv(config, shellName) {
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
    for (const [key, value] of Object.entries(config.shell.env || {})) {
      if (value === null || value === false) delete env[key];
      else env[key] = String(value);
    }
    return env;
  }

  /** Start a shell for a window. Returns { id, pid, shell } or { error }. */
  create(webContents, config, { cols, rows, cwd } = {}) {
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
        env: this.buildEnv(config, shellName),
      });
    } catch (err) {
      return { error: `Couldn't start ${shell}: ${err.message}` };
    }

    const id = this.nextId++;
    const session = {
      id, proc, webContents, shell, shellName, buffer: [], bufferSize: 0, flushTimer: null,
      unacked: 0, paused: false, lastProcess: shellName, poll: null, exited: false,
    };
    this.sessions.set(id, session);

    const send = (channel, ...payload) => {
      if (!webContents.isDestroyed()) webContents.send(channel, id, ...payload);
    };
    const flush = () => {
      clearTimeout(session.flushTimer);
      session.flushTimer = null;
      if (!session.bufferSize) return;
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
      flush();
      send('pty:exit', { exitCode, signal });
      this.sessions.delete(id);
    });

    session.poll = setInterval(() => {
      const name = this.foregroundProcess(id);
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
    this.sessions.delete(id);
    try {
      s.proc.kill();
    } catch {
      // Already gone.
    }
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
