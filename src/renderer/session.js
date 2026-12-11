// One terminal: an xterm.js instance wired to a shell process, plus everything
// NeoTerm learns about it (current folder, running command, exit status).

import { acceleratorFromEvent, isShellName, processName } from '../shared/defaults.js';
import { fontStack, loadFont } from './fonts.js';
import { formatDuration, frameThrottle, h, icon, shellQuote } from './lib/util.js';
import { seeThrough, xtermTheme } from './theme.js';
import { FitAddon, SearchAddon, SerializeAddon, Terminal, Unicode11Addon, WebLinksAddon, WebglAddon } from './vendor.js';

const ACK_EVERY = 50_000; // characters drawn between progress reports to the main process
const MAX_PROMPT_MARKS = 3000;
let nextKey = 1;

export class TerminalSession {
  /**
   * @param {object} app  shared app object (config, theme, info, event hooks)
   * @param {{ cwd?: string|null }} options
   */
  constructor(app, { cwd = null, repo = null, adopt = null } = {}) {
    this.app = app;
    this.repo = repo; // the tab's push target, for a pane opened in that tab
    this.adopt = adopt; // a snapshot from another window: take over its running shell
    this.key = `p${nextKey++}`;
    this.ptyId = null;
    this.startCwd = cwd;
    this.cwd = cwd;
    this.shellName = '';
    this.process = '';
    this.programTitle = '';
    this.hasIntegration = false;
    this.running = null; // { command, startedAt, marker }
    this.lastExit = null; // { code, duration, command }
    this.pendingCommand = '';
    this.prompts = [];
    this.marks = new Map();
    this.visible = false;
    this.started = false;
    this.exited = false;
    this.disposed = false;
    this.unacked = 0;
    this.bornAt = Date.now();
    this.findState = { index: -1, count: 0 };
    this.onFindResults = null;

    this.termEl = h('div', { class: 'pane-term' });
    this.chipEl = h('div', { class: 'pane-chip', hidden: true });
    this.tipEl = h('div', { class: 'link-tip', hidden: true });
    this.jumpEl = h('button', {
      class: 'jump-bottom', hidden: true, title: 'Jump to the latest output', 'aria-label': 'Jump to the latest output',
      onclick: () => {
        this.term.scrollToBottom();
        this.focus();
      },
    }, icon('arrowDown', 14));
    this.overlayEl = h('div', { class: 'pane-overlay' }, this.chipEl, this.jumpEl, this.tipEl);
    this.el = h('div', { class: 'pane', dataset: { pane: this.key } }, this.termEl, this.overlayEl);

    this.el.addEventListener('dragover', (event) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    });
    this.el.addEventListener('drop', (event) => this.handleDrop(event));
    this.termEl.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (this.app.config.behavior.rightClick === 'paste') this.pasteFromClipboard();
      else this.app.showPaneMenu(this);
    });
    // Clicking the padding around the text should still focus the terminal.
    this.el.addEventListener('mousedown', (event) => {
      if (event.target === this.termEl || event.target === this.el) {
        event.preventDefault();
        this.focus();
      }
    });

    this.scheduleFit = frameThrottle(() => this.fit());
    this.resizeObserver = new ResizeObserver(() => this.scheduleFit());
  }

  // ---- lifecycle -------------------------------------------------------------

  /** Create the terminal and its shell. The pane must already be on screen. */
  async start() {
    if (this.started || this.disposed) return;
    this.started = true;
    const { config } = this.app;
    const translucent = seeThrough(config);

    await Promise.race([
      loadFont(config.text.fontFamily, config.text.fontWeight, config.text.fontWeightBold),
      new Promise((resolve) => setTimeout(resolve, 1200)),
    ]);
    if (this.disposed) return;

    const term = new Terminal({
      allowProposedApi: true,
      allowTransparency: translucent,
      fontFamily: fontStack(config.text.fontFamily),
      fontSize: config.text.fontSize,
      fontWeight: config.text.fontWeight,
      fontWeightBold: config.text.fontWeightBold,
      lineHeight: config.text.lineHeight,
      letterSpacing: config.text.letterSpacing,
      cursorStyle: config.text.cursorStyle,
      cursorBlink: config.text.cursorBlink,
      cursorInactiveStyle: 'outline',
      cursorWidth: 2,
      drawBoldTextInBrightColors: config.text.boldIsBright,
      minimumContrastRatio: config.text.minimumContrast,
      scrollback: config.behavior.scrollback,
      macOptionIsMeta: config.behavior.optionIsMeta,
      macOptionClickForcesSelection: true,
      rightClickSelectsWord: false,
      theme: xtermTheme(this.app.theme, translucent),
      linkHandler: {
        activate: (event, uri) => this.openLink(event, uri),
        hover: (event) => this.showLinkTip(event),
        leave: () => this.hideLinkTip(),
        allowNonHttpProtocols: false,
      },
    });
    this.term = term;
    this.translucent = translucent;

    this.fitAddon = new FitAddon();
    this.searchAddon = new SearchAddon();
    this.serializeAddon = new SerializeAddon(); // for moving this pane to another window
    term.loadAddon(this.fitAddon);
    term.loadAddon(this.searchAddon);
    term.loadAddon(this.serializeAddon);
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = '11';
    term.loadAddon(new WebLinksAddon((event, uri) => this.openLink(event, uri), {
      hover: (event) => this.showLinkTip(event),
      leave: () => this.hideLinkTip(),
    }));

    term.open(this.termEl);
    if (this.visible) this.enableWebgl();
    this.fit();
    this.resizeObserver.observe(this.termEl);

    this.registerHandlers();

    if (this.adopt) {
      await this.adoptShell();
      return;
    }

    const result = await window.neo.pty.create({ cols: term.cols, rows: term.rows, cwd: this.startCwd, repo: this.repo });
    if (this.disposed) {
      if (result?.id) window.neo.pty.kill(result.id);
      return;
    }
    if (!result || result.error) {
      this.exited = true;
      this.showNotice(result?.error || "Couldn't start the shell.", 'Check the shell program in Settings, under Shell.');
      return;
    }
    this.ptyId = result.id;
    this.shellName = result.shellName;
    this.process = result.shellName;
    if (!this.cwd) this.cwd = result.cwd;
    this.app.registerPty(this);
    // The window may have been resized while the shell was starting.
    window.neo.pty.resize(this.ptyId, term.cols, term.rows);
    this.app.sessionChanged(this);
  }

  registerHandlers() {
    const { term } = this;

    term.attachCustomKeyEventHandler((event) => this.handleKey(event));

    term.onData((data) => {
      if (this.ptyId === null || this.exited) return;
      window.neo.pty.write(this.ptyId, data);
      this.app.userInput(this, data);
      if (!this.hasIntegration && data.includes('\r')) this.refreshCwdSoon();
    });
    term.onBinary((data) => {
      if (this.ptyId !== null && !this.exited) window.neo.pty.write(this.ptyId, data);
    });

    term.onResize(({ cols, rows }) => {
      if (this.ptyId !== null && !this.exited) window.neo.pty.resize(this.ptyId, cols, rows);
      if (Date.now() - this.bornAt > 1500 && this.visible) this.showChip(`${cols} × ${rows}`);
      this.app.sessionChanged(this);
    });

    term.onTitleChange((title) => {
      this.programTitle = title;
      this.app.sessionChanged(this);
    });

    term.onBell(() => this.app.bell(this));

    term.onSelectionChange(() => {
      if (this.app.config.behavior.copyOnSelect && term.hasSelection()) {
        window.neo.clipboard.write(term.getSelection());
      }
    });

    term.onScroll(() => this.updateJump());
    term.onWriteParsed(() => this.updateJump());

    this.searchAddon.onDidChangeResults(({ resultIndex, resultCount }) => {
      this.findState = { index: resultIndex, count: resultCount };
      this.onFindResults?.(this.findState);
    });

    term.textarea?.addEventListener('focus', () => this.app.paneFocused(this));

    // Shell integration: current folder (OSC 7), prompt and command marks
    // (OSC 133), and the command text (NeoTerm's own OSC 7701).
    term.parser.registerOscHandler(7, (data) => {
      this.setCwdFromUrl(data);
      return true;
    });
    term.parser.registerOscHandler(133, (data) => {
      this.handleMark(data);
      return true;
    });
    term.parser.registerOscHandler(7701, (data) => {
      if (data.startsWith('C;')) this.pendingCommand = data.slice(2).trim();
      return true;
    });
  }

  /** Output from the shell. */
  receive(data) {
    if (this.disposed || !this.term) return;
    this.term.write(data, () => {
      this.unacked += data.length;
      if (this.unacked >= ACK_EVERY && this.ptyId !== null) {
        window.neo.pty.ack(this.ptyId, this.unacked);
        this.unacked = 0;
      }
    });
    if (!this.visible) this.app.backgroundOutput(this);
  }

  handleExit({ exitCode }) {
    this.exited = true;
    this.running = null;
    const quickFailure = exitCode !== 0 && Date.now() - this.bornAt < 2500;
    if (quickFailure) {
      this.showNotice(
        `The shell exited right away with code ${exitCode}.`,
        'If you changed the shell program or its arguments, check them in Settings, under Shell.',
      );
      this.app.sessionChanged(this);
    } else {
      this.app.sessionExited(this);
    }
  }

  /**
   * Everything another window needs to carry on this pane: its screen and
   * history (colours included), folder and shell. The shell keeps running.
   */
  snapshot() {
    return {
      ptyId: this.ptyId,
      state: this.serializeAddon ? this.serializeAddon.serialize({ scrollback: 5000 }) : '',
      cwd: this.cwd,
      shellName: this.shellName,
      process: this.process,
      programTitle: this.programTitle,
      hasIntegration: this.hasIntegration,
      exited: this.exited,
    };
  }

  /** Pick up a pane moved here from another window. */
  async adoptShell() {
    const snap = this.adopt;
    this.adopt = null;
    const { term } = this;
    if (snap.state) await new Promise((resolve) => term.write(snap.state, resolve));
    this.cwd = snap.cwd;
    this.shellName = snap.shellName;
    this.process = snap.process || snap.shellName;
    this.programTitle = snap.programTitle || '';
    this.hasIntegration = Boolean(snap.hasIntegration);
    if (snap.exited || snap.ptyId === null) {
      this.exited = true;
      this.app.sessionChanged(this);
      return;
    }
    this.ptyId = snap.ptyId;
    this.app.registerPty(this); // before adopting: buffered output arrives straight away
    const result = await window.neo.pty.adopt(snap.ptyId);
    if (this.disposed) return;
    if (!result) {
      this.app.unregisterPty(this);
      this.exited = true;
      this.showNotice('This terminal’s shell ended while it was being moved.', '');
      return;
    }
    window.neo.pty.resize(this.ptyId, term.cols, term.rows);
    this.app.sessionChanged(this);
  }

  /** Leave this window without stopping the shell (it is moving to another). */
  release() {
    this.released = true;
    this.dispose();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver.disconnect();
    clearTimeout(this.chipTimer);
    clearTimeout(this.cwdTimer);
    if (this.ptyId !== null) {
      this.app.unregisterPty(this);
      if (!this.exited && !this.released) window.neo.pty.kill(this.ptyId);
    }
    this.disableWebgl();
    this.term?.dispose();
    this.el.remove();
  }

  // ---- keyboard ----------------------------------------------------------------

  handleKey(event) {
    if (event.type !== 'keydown') return true;
    // Shortcuts that belong to a menu command: stay out of the way.
    const combo = acceleratorFromEvent(event);
    if (combo && this.app.boundKeys.has(combo)) return false;

    const behavior = this.app.config.behavior;
    const plain = !event.ctrlKey && !event.altKey;
    if (behavior.shiftEnterNewline && event.key === 'Enter' && event.shiftKey && plain && !event.metaKey) {
      event.preventDefault();
      this.send('\x1b\r');
      return false;
    }
    if (this.app.info.isMac && behavior.naturalEditing && event.metaKey && plain && !event.shiftKey) {
      const sequence = { ArrowLeft: '\x01', ArrowRight: '\x05', Backspace: '\x15' }[event.key];
      if (sequence) {
        event.preventDefault();
        this.send(sequence);
        return false;
      }
    }
    return true;
  }

  /** Send text to the shell as if typed. */
  send(data) {
    if (this.ptyId === null || this.exited) return;
    window.neo.pty.write(this.ptyId, data);
    this.app.userInput(this, data);
  }

  async pasteFromClipboard() {
    const text = await window.neo.clipboard.read();
    if (text && this.term) this.term.paste(text);
    this.focus();
  }

  handleDrop(event) {
    const files = [...(event.dataTransfer?.files || [])];
    if (!files.length) return;
    event.preventDefault();
    const paths = files.map((file) => window.neo.pathForFile(file)).filter(Boolean);
    if (paths.length && this.term) this.term.paste(`${paths.map(shellQuote).join(' ')} `);
    this.focus();
  }

  // ---- what the shell tells us ---------------------------------------------------

  setCwdFromUrl(url) {
    let path = url.replace(/^file:\/\/[^/]*/, '');
    try {
      path = decodeURIComponent(path);
    } catch {
      // Keep the raw text if it wasn't percent-encoded properly.
    }
    if (!path.startsWith('/')) return;
    this.hasIntegration = true;
    if (path !== this.cwd) {
      this.cwd = path;
      this.app.sessionChanged(this);
    }
  }

  handleMark(data) {
    const [kind, arg] = data.split(';');
    const { term } = this;
    if (kind === 'A') {
      this.hasIntegration = true;
      const marker = term.registerMarker(0);
      if (marker) {
        this.currentPrompt = marker;
        this.prompts.push(marker);
        if (this.prompts.length > MAX_PROMPT_MARKS) this.prompts.shift()?.dispose();
      }
    } else if (kind === 'C') {
      this.running = { command: this.pendingCommand, startedAt: Date.now(), marker: this.currentPrompt };
      this.pendingCommand = '';
      this.setMark(this.currentPrompt, 'running');
      this.app.sessionChanged(this);
    } else if (kind === 'D') {
      if (!this.running) return;
      const code = Number.parseInt(arg, 10) || 0;
      const finished = { code, duration: Date.now() - this.running.startedAt, command: this.running.command };
      this.setMark(this.running.marker, code === 0 ? 'ok' : 'fail', finished);
      this.running = null;
      this.lastExit = finished;
      this.programTitle = '';
      this.app.commandFinished(this, finished);
      this.app.sessionChanged(this);
    }
  }

  /** Draw (or recolor) the small result bar beside a command's prompt line. */
  setMark(marker, state, finished) {
    if (!marker || marker.isDisposed || !this.app.config.appearance.commandMarks) return;
    let mark = this.marks.get(marker.id);
    if (!mark) {
      const decoration = this.term.registerDecoration({ marker, x: 0, width: 1, layer: 'top' });
      if (!decoration) return;
      mark = { decoration, state, title: '' };
      this.marks.set(marker.id, mark);
      decoration.onRender((element) => {
        element.classList.add('cmd-mark');
        element.dataset.state = mark.state;
        element.title = mark.title;
      });
      marker.onDispose(() => this.marks.delete(marker.id));
    }
    mark.state = state;
    if (finished) {
      mark.title = finished.code === 0
        ? `Finished in ${formatDuration(finished.duration)}`
        : `Exited with code ${finished.code} after ${formatDuration(finished.duration)}`;
    }
    if (mark.decoration.element) {
      mark.decoration.element.dataset.state = state;
      mark.decoration.element.title = mark.title;
    }
  }

  clearMarks() {
    for (const mark of this.marks.values()) mark.decoration.dispose();
    this.marks.clear();
  }

  /** Scroll to the command before (-1) or after (+1) the top of the view. */
  jumpToCommand(direction) {
    const live = this.prompts.filter((m) => !m.isDisposed && m.line >= 0);
    if (!live.length) return false;
    const top = this.term.buffer.active.viewportY;
    const target = direction < 0
      ? [...live].reverse().find((m) => m.line < top)
      : live.find((m) => m.line > top);
    if (target) this.term.scrollToLine(target.line);
    else if (direction > 0) this.term.scrollToBottom();
    return true;
  }

  /** Current folder: reported by the shell, or looked up when it doesn't say. */
  async currentCwd() {
    if (this.hasIntegration || this.ptyId === null || this.exited) return this.cwd;
    const found = await window.neo.pty.cwd(this.ptyId);
    if (found) this.cwd = found;
    return this.cwd;
  }

  refreshCwdSoon() {
    clearTimeout(this.cwdTimer);
    this.cwdTimer = setTimeout(async () => {
      if (this.disposed || this.hasIntegration) return;
      const before = this.cwd;
      await this.currentCwd();
      if (this.cwd !== before) this.app.sessionChanged(this);
    }, 450);
  }

  setProcess(name) {
    const clean = processName(name);
    if (clean === this.process) return;
    this.process = clean;
    if (isShellName(clean) && !this.hasIntegration) {
      this.programTitle = '';
      this.refreshCwdSoon();
    }
    this.app.sessionChanged(this);
  }

  /** True when something other than the shell is in the foreground. */
  get busy() {
    if (this.exited) return false;
    if (this.running) return true;
    return Boolean(this.process) && !isShellName(this.process) && this.process !== this.shellName;
  }

  /** What is running, in words, for confirmations and the status bar. */
  get busyLabel() {
    if (this.process && !isShellName(this.process)) return this.process;
    if (this.running?.command) return this.running.command.split(/\s+/)[0];
    return 'a command';
  }

  // ---- appearance ------------------------------------------------------------------

  async applyConfig(config, theme) {
    const { term } = this;
    if (!term) return;
    const text = config.text;
    const fontChanged = term.options.fontFamily !== fontStack(text.fontFamily)
      || term.options.fontWeight !== text.fontWeight
      || term.options.fontWeightBold !== text.fontWeightBold;
    if (fontChanged) {
      await loadFont(text.fontFamily, text.fontWeight, text.fontWeightBold);
      if (this.disposed) return;
    }
    const translucent = seeThrough(config);
    const set = (key, value) => {
      if (JSON.stringify(term.options[key]) !== JSON.stringify(value)) term.options[key] = value;
    };
    set('fontFamily', fontStack(text.fontFamily));
    set('fontSize', text.fontSize);
    set('fontWeight', text.fontWeight);
    set('fontWeightBold', text.fontWeightBold);
    set('lineHeight', text.lineHeight);
    set('letterSpacing', text.letterSpacing);
    set('cursorStyle', text.cursorStyle);
    set('cursorBlink', text.cursorBlink);
    set('drawBoldTextInBrightColors', text.boldIsBright);
    set('minimumContrastRatio', text.minimumContrast);
    set('scrollback', config.behavior.scrollback);
    set('macOptionIsMeta', config.behavior.optionIsMeta);
    set('theme', xtermTheme(theme, translucent));
    if (translucent !== this.translucent) {
      this.translucent = translucent;
      term.options.allowTransparency = translucent;
      // The GPU renderer reads the transparency setting only when it starts.
      if (this.webgl) {
        this.disableWebgl();
        this.enableWebgl();
      }
    }
    if (!config.appearance.commandMarks) this.clearMarks();
    this.fit();
  }

  setVisible(visible) {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!this.term) return;
    // GPU contexts are limited, so only terminals on screen hold one.
    if (visible) {
      this.enableWebgl();
      this.scheduleFit();
    } else {
      this.disableWebgl();
    }
  }

  enableWebgl() {
    if (this.webgl || !this.term) return;
    try {
      const addon = new WebglAddon();
      addon.onContextLoss(() => this.disableWebgl());
      this.term.loadAddon(addon);
      this.webgl = addon;
    } catch {
      this.webgl = null; // The built-in renderer keeps working.
    }
  }

  disableWebgl() {
    try {
      this.webgl?.dispose();
    } catch {
      // Already torn down.
    }
    this.webgl = null;
  }

  fit() {
    if (!this.term || !this.visible || this.disposed) return;
    const size = this.fitAddon.proposeDimensions();
    if (!size || !Number.isFinite(size.cols) || !Number.isFinite(size.rows)) return;
    const cols = Math.max(2, size.cols);
    const rows = Math.max(1, size.rows);
    if (cols !== this.term.cols || rows !== this.term.rows) this.term.resize(cols, rows);
  }

  focus() {
    this.term?.focus();
  }

  get size() {
    return this.term ? { cols: this.term.cols, rows: this.term.rows } : { cols: 0, rows: 0 };
  }

  // ---- small overlays -------------------------------------------------------------

  showChip(text) {
    this.chipEl.textContent = text;
    this.chipEl.hidden = false;
    clearTimeout(this.chipTimer);
    this.chipTimer = setTimeout(() => {
      this.chipEl.hidden = true;
    }, 900);
  }

  updateJump() {
    const buffer = this.term.buffer.active;
    const scrolledUp = buffer.viewportY < buffer.baseY;
    if (this.jumpEl.hidden === scrolledUp) this.jumpEl.hidden = !scrolledUp;
  }

  openLink(event, uri) {
    const wanted = this.app.info.isMac ? event.metaKey : event.ctrlKey;
    if (wanted) window.neo.openExternal(uri);
  }

  showLinkTip(event) {
    const box = this.el.getBoundingClientRect();
    this.tipEl.textContent = this.app.info.isMac ? 'Hold ⌘ and click to open' : 'Hold Ctrl and click to open';
    this.tipEl.style.left = `${Math.max(8, Math.min(event.clientX - box.left + 12, box.width - 190))}px`;
    this.tipEl.style.top = `${Math.max(8, event.clientY - box.top - 34)}px`;
    this.tipEl.hidden = false;
  }

  hideLinkTip() {
    this.tipEl.hidden = true;
  }

  /** A message over a terminal whose shell never started or died at once. */
  showNotice(message, detail) {
    this.noticeEl?.remove();
    this.noticeEl = h('div', { class: 'pane-notice', role: 'alert' },
      h('p', { class: 'pane-notice-title' }, message),
      detail ? h('p', { class: 'pane-notice-detail' }, detail) : null,
      h('div', { class: 'pane-notice-actions' },
        h('button', { class: 'btn primary', onclick: () => this.app.restartSession(this) }, 'Try again'),
        h('button', { class: 'btn', onclick: () => this.app.run('settings.open', 'shell') }, 'Open Shell settings'),
        h('button', { class: 'btn', onclick: () => this.app.sessionExited(this) }, 'Close'),
      ));
    this.overlayEl.append(this.noticeEl);
  }

  // ---- find ---------------------------------------------------------------------------

  find(query, { backwards = false, caseSensitive = false, regex = false, incremental = false } = {}) {
    if (!this.term) return false;
    if (!query) {
      this.clearFind();
      return false;
    }
    const theme = this.app.theme;
    const options = {
      caseSensitive,
      regex,
      incremental,
      decorations: {
        matchBackground: theme.selection,
        matchOverviewRuler: theme.selection,
        activeMatchBackground: theme.accent,
        activeMatchColorOverviewRuler: theme.accent,
      },
    };
    try {
      return backwards ? this.searchAddon.findPrevious(query, options) : this.searchAddon.findNext(query, options);
    } catch {
      return false; // An unfinished regular expression, for instance.
    }
  }

  clearFind() {
    this.searchAddon?.clearDecorations();
    this.findState = { index: -1, count: 0 };
    this.onFindResults?.(this.findState);
  }
}
