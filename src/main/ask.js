// "Ask": questions about a folder, answered by the Claude Code CLI.
//
// Each question runs `claude -p` in the tab's folder with only its read and
// search tools (Read, Grep, Glob): it can look through files but can't run
// commands, change anything, or reach connected services (MCP servers,
// skills and user plugins are left out, which also keeps each question small).
// Its streamed JSON is turned into a few simple events for the window. A
// follow-up resumes the same Claude Code session.

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TOOLS = 'Read,Grep,Glob';

const SYSTEM = (cwd) => [
  'You are answering questions inside NeoTerm, a terminal app, about the files in this folder:',
  cwd,
  'Answer concisely in Markdown. Refer to files by their path relative to that folder.',
  'You can only read and search files. You cannot run commands, edit files, or go online:',
  'if the question needs that, say what to run instead.',
].join('\n');

let cachedClaude;

/** Where the `claude` CLI is, or null. Apps opened from Finder get a short PATH, so look around. */
export function findClaude() {
  if (cachedClaude !== undefined) return Promise.resolve(cachedClaude);
  const override = process.env.NEOTERM_TEST && process.env.NEOTERM_CLAUDE_BIN;
  if (override) return Promise.resolve((cachedClaude = override));
  const home = os.homedir();
  const known = [
    path.join(home, '.local/bin/claude'),
    path.join(home, '.claude/local/claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ];
  const found = known.find((p) => {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  if (found) return Promise.resolve((cachedClaude = found));
  // Last resort: ask a login shell, which has the user's PATH.
  const shell = process.env.SHELL || '/bin/zsh';
  return new Promise((resolve) => {
    execFile(shell, ['-lc', 'command -v claude'], { timeout: 5000 }, (err, stdout) => {
      const p = String(stdout || '').trim().split('\n').pop();
      cachedClaude = !err && p && p.startsWith('/') ? p : null;
      resolve(cachedClaude);
    });
  });
}

/** One line describing a tool call, e.g. `Searched for "add"`. */
function describeTool(name, input = {}, cwd = '') {
  const rel = (p) => (p && cwd && p.startsWith(`${cwd}/`) ? p.slice(cwd.length + 1) : p);
  if (name === 'Read') return { verb: 'Read', what: rel(input.file_path) || 'a file' };
  if (name === 'Grep') return { verb: 'Searched for', what: input.pattern || '', where: rel(input.path) || input.glob || '' };
  if (name === 'Glob') return { verb: 'Listed', what: input.pattern || 'files', where: rel(input.path) || '' };
  return { verb: name, what: '' };
}

export class AskManager {
  constructor() {
    this.runs = new Map(); // id → { proc, webContents }
  }

  /**
   * Ask a question. Events go to the window as ('ask:event', id, event):
   * { kind: 'text', text } | { kind: 'tool', verb, what, where }
   * | { kind: 'done', sessionId } | { kind: 'error', message, sessionId }.
   */
  async start(webContents, { id, prompt, cwd, sessionId }) {
    const send = (event) => {
      if (!webContents.isDestroyed()) webContents.send('ask:event', id, event);
    };
    const claude = await findClaude();
    if (!claude) {
      send({ kind: 'error', message: "Claude Code isn't installed, or NeoTerm can't find it. Install it from claude.com/claude-code, then try again." });
      return;
    }
    let dir = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
    dir = fs.realpathSync(dir);

    const args = [
      '-p', String(prompt),
      '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--tools', TOOLS,
      '--strict-mcp-config', '--disable-slash-commands', '--setting-sources', 'project',
      '--append-system-prompt', SYSTEM(dir),
    ];
    if (sessionId && /^[0-9a-f-]{36}$/i.test(sessionId)) args.push('--resume', sessionId);

    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      if (key === 'NEOTERM_FAKE_CLAUDE_LOG' && process.env.NEOTERM_TEST) continue; // the smoke test's stand-in reads it
      if (/^(ELECTRON_|NEOTERM_|npm_)/.test(key) || key === 'CLAUDECODE' || key.startsWith('CLAUDE_CODE_')) delete env[key];
    }
    const home = os.homedir();
    env.PATH = [path.join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', env.PATH].filter(Boolean).join(':');

    let proc;
    try {
      proc = spawn(claude, args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      send({ kind: 'error', message: `Couldn't start Claude Code: ${err.message}` });
      return;
    }
    this.runs.set(id, { proc, webContents });

    let buffer = '';
    let stderr = '';
    let newSession = sessionId || null;
    let finished = false;
    let wroteText = false;
    let pendingBreak = false;

    const handle = (e) => {
      if (e.session_id) newSession = e.session_id;
      if (e.type === 'stream_event') {
        const ev = e.event || {};
        if (ev.type === 'message_start' && wroteText) pendingBreak = true;
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
          send({ kind: 'text', text: (pendingBreak ? '\n\n' : '') + ev.delta.text });
          pendingBreak = false;
          wroteText = true;
        }
      } else if (e.type === 'assistant') {
        for (const block of e.message?.content || []) {
          if (block.type === 'tool_use') send({ kind: 'tool', ...describeTool(block.name, block.input, dir) });
        }
      } else if (e.type === 'result') {
        finished = true;
        if (e.is_error || e.subtype !== 'success') {
          send({ kind: 'error', message: String(e.result || e.error || 'Claude Code stopped with an error.'), sessionId: newSession });
        } else {
          if (!wroteText && e.result) send({ kind: 'text', text: String(e.result) });
          send({ kind: 'done', sessionId: newSession });
        }
      }
    };

    proc.stdout.on('data', (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        try {
          handle(JSON.parse(line));
        } catch {
          // Not an event line; ignore.
        }
      }
    });
    proc.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    proc.on('error', (err) => {
      if (finished) return;
      finished = true;
      send({ kind: 'error', message: `Couldn't start Claude Code: ${err.message}` });
    });
    proc.on('close', (code, signal) => {
      this.runs.delete(id);
      if (finished) return;
      finished = true;
      if (signal) send({ kind: 'done', sessionId: newSession, stopped: true });
      else {
        const detail = stderr.trim().split('\n').filter(Boolean).slice(-3).join('\n');
        send({ kind: 'error', message: detail || `Claude Code exited with code ${code}.`, sessionId: newSession });
      }
    });
  }

  stop(id) {
    const run = this.runs.get(id);
    if (run) run.proc.kill('SIGTERM');
  }

  stopForWebContents(webContents) {
    for (const [id, run] of this.runs) if (run.webContents === webContents) this.stop(id);
  }
}
