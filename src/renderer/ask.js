// The Ask panel: a chat about the open tab's folder, answered by the Claude
// Code CLI (see src/main/ask.js). The search button and ⌘⇧A open it. Each tab
// keeps its own conversation while it stays in the same folder.

import { h, icon, prettyPath } from './lib/util.js';

let nextAsk = 1;

// ---- a small Markdown renderer ---------------------------------------------
// Answers are Markdown. Everything becomes text nodes and a few elements, so
// nothing in an answer can run or load anything.

function inline(text) {
  const out = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (m[1]) out.push(h('code', {}, t.slice(1, -1)));
    else if (m[2]) out.push(h('strong', {}, t.slice(2, -2)));
    else {
      const [, label, href] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t);
      out.push(/^https?:\/\//.test(href)
        ? h('a', { href, onclick: (e) => { e.preventDefault(); window.neo.openExternal?.(href); } }, label)
        : label);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function renderMarkdown(source) {
  const blocks = [];
  const lines = String(source).replace(/\r/g, '').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const code = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++; // closing fence (or end while still streaming)
      blocks.push(h('pre', {}, h('code', {}, code.join('\n'))));
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(h(`h${Math.min(heading[1].length + 2, 6)}`, {}, inline(heading[2])));
      i++;
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(h('li', {}, inline(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''))));
        i++;
      }
      blocks.push(h(ordered ? 'ol' : 'ul', {}, items));
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|\s*([-*]|\d+\.)\s+)/.test(lines[i])) para.push(lines[i++]);
    blocks.push(h('p', {}, inline(para.join(' '))));
  }
  return blocks;
}

// ---- the panel ---------------------------------------------------------------

export class Ask {
  constructor(app) {
    this.app = app;
    this.el = null;
    this.chats = new Map(); // tab id → { cwd, sessionId, messages: [{ role, text, tools, error }] }
    this.running = null; // { id, tabId, message }
    window.neo.ask.onEvent((id, event) => this.receive(id, event));
  }

  get isOpen() {
    return Boolean(this.el);
  }

  /** The open tab's folder. */
  folder() {
    const session = this.app.workspace.activeSession;
    return session?.cwd || session?.startCwd || this.app.info.home;
  }

  chatFor(tab) {
    const cwd = this.folder();
    let chat = this.chats.get(tab.id);
    // A different folder is a different conversation.
    if (!chat || chat.cwd !== cwd) {
      if (!this.running || this.running.tabId !== tab.id) {
        chat = { cwd, sessionId: null, messages: [] };
        this.chats.set(tab.id, chat);
      }
    }
    return chat;
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    const tab = this.app.workspace.activeTab;
    if (!tab) return;
    this.close();
    this.tab = tab;
    this.chat = this.chatFor(tab);

    this.list = h('div', { class: 'ask-list', role: 'log', 'aria-live': 'polite' });
    this.input = h('textarea', {
      class: 'ask-input', rows: 1, spellcheck: true, 'aria-label': 'Ask about this folder',
      placeholder: 'Ask about the files in this folder…',
    });
    this.sendBtn = h('button', { class: 'ask-send', type: 'submit', 'aria-label': 'Send', title: 'Send (↩)' }, icon('arrowUp', 16));
    const form = h('form', { class: 'ask-form' }, this.input, this.sendBtn);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.running && this.running.tabId === this.tab.id) this.stop();
      else this.send();
    });
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    this.input.addEventListener('input', () => this.fitInput());

    const panel = h('div', { class: 'ask-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ask-title' },
      h('div', { class: 'ask-head' },
        icon('sparkle', 16),
        h('span', { class: 'ask-title', id: 'ask-title' }, 'Ask Claude'),
        h('span', { class: 'ask-folder', title: this.chat.cwd }, icon('folder', 13), prettyPath(this.chat.cwd, this.app.info.home)),
        h('span', { class: 'ask-fill' }),
        h('button', {
          class: 'btn quiet small', type: 'button', title: 'Start a new conversation', onclick: () => this.newChat(),
        }, 'New chat'),
        h('button', {
          class: 'icon-btn small', type: 'button', 'aria-label': 'Close', title: 'Close (esc)', onclick: () => this.close(),
        }, icon('x', 13))),
      this.list,
      form,
      h('div', { class: 'ask-foot' }, 'Claude Code can read and search this folder. It can’t run commands or change files.'));
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.close();
      }
    });

    this.el = h('div', {
      class: 'ask-backdrop',
      onpointerdown: (event) => {
        if (event.target === this.el) this.close();
      },
    }, panel);
    document.body.append(this.el);
    this.renderAll();
    this.syncButton();
    this.input.focus();
  }

  close() {
    if (!this.el) return;
    this.el.remove();
    this.el = null;
    this.app.workspace.activeSession?.focus();
  }

  newChat() {
    if (this.running && this.running.tabId === this.tab.id) this.stop();
    this.chat = { cwd: this.folder(), sessionId: null, messages: [] };
    this.chats.set(this.tab.id, this.chat);
    this.renderAll();
    this.input.focus();
  }

  send() {
    const prompt = this.input.value.trim();
    if (!prompt || this.running) return;
    const chat = this.chat;
    chat.messages.push({ role: 'user', text: prompt });
    const message = { role: 'assistant', text: '', tools: [], pending: true };
    chat.messages.push(message);
    const id = `ask${nextAsk++}`;
    this.running = { id, tabId: this.tab.id, chat, message };
    this.input.value = '';
    this.fitInput();
    this.renderAll();
    this.syncButton();
    window.neo.ask.start({ id, prompt, cwd: chat.cwd, sessionId: chat.sessionId });
  }

  stop() {
    if (this.running) window.neo.ask.stop(this.running.id);
  }

  receive(id, event) {
    const run = this.running;
    if (!run || run.id !== id) return;
    const { message, chat } = run;
    if (event.kind === 'text') message.text += event.text;
    else if (event.kind === 'tool') message.tools.push(event);
    else {
      if (event.sessionId) chat.sessionId = event.sessionId;
      if (event.kind === 'error') message.error = event.message;
      if (event.stopped) message.stopped = true;
      message.pending = false;
      this.running = null;
      this.syncButton();
    }
    if (this.el && this.chat === chat) this.scheduleRender();
  }

  // ---- drawing -----------------------------------------------------------------

  scheduleRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.renderAll();
    });
  }

  renderAll() {
    if (!this.el) return;
    const { list } = this;
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    if (!this.chat.messages.length) {
      list.replaceChildren(h('div', { class: 'ask-empty' },
        h('p', {}, 'Ask anything about the files here.'),
        h('ul', {},
          ['What does this project do?', 'Where is the config loaded?', 'Which files mention “TODO”?'].map((q) => h('li', {},
            h('button', {
              class: 'ask-suggest', type: 'button',
              onclick: () => {
                this.input.value = q;
                this.send();
              },
            }, q))))));
      return;
    }
    list.replaceChildren(...this.chat.messages.map((m) => this.renderMessage(m)));
    if (atBottom || this.running) list.scrollTop = list.scrollHeight;
  }

  renderMessage(m) {
    if (m.role === 'user') return h('div', { class: 'ask-msg user' }, h('div', { class: 'ask-bubble' }, m.text));
    const parts = [];
    if (m.tools.length) {
      parts.push(h('ul', { class: 'ask-tools' }, m.tools.map((t) => h('li', {},
        icon(t.verb === 'Read' ? 'file' : t.verb === 'Listed' ? 'folder' : 'search', 12),
        h('span', {}, `${t.verb} `),
        t.what ? h('code', {}, t.what) : null,
        t.where ? h('span', { class: 'ask-where' }, ` in ${t.where}`) : null))));
    }
    if (m.text) parts.push(h('div', { class: 'ask-answer' }, renderMarkdown(m.text)));
    if (m.pending && !m.text) parts.push(h('div', { class: 'ask-thinking' }, h('span'), h('span'), h('span')));
    if (m.error) parts.push(h('div', { class: 'ask-error', role: 'alert' }, m.error));
    if (m.stopped) parts.push(h('div', { class: 'ask-stopped' }, 'Stopped.'));
    return h('div', { class: 'ask-msg assistant' }, parts);
  }

  syncButton() {
    if (!this.el) return;
    const busy = Boolean(this.running && this.running.tabId === this.tab.id);
    this.sendBtn.replaceChildren(icon(busy ? 'stop' : 'arrowUp', 16));
    this.sendBtn.setAttribute('aria-label', busy ? 'Stop' : 'Send');
    this.sendBtn.title = busy ? 'Stop' : 'Send (↩)';
    this.sendBtn.classList.toggle('busy', busy);
  }

  fitInput() {
    const { input } = this;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }
}
