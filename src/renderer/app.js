// Starts the window and connects the pieces: settings, theme, tabs and
// panes, the palette, the settings panel, and commands from the app menu.

import { ACTIONS, DEFAULT_CONFIG, isShellName, keysFor, normalizeAccelerator } from '../shared/defaults.js';
import { findTheme, resolveTheme } from '../shared/themes.js';
import { FindBar } from './findbar.js';
import { clamp, folderName, formatDuration, frameThrottle, h, icon, prettyPath } from './lib/util.js';
import { Palette } from './palette.js';
import { Settings } from './settings.js';
import { StatusBar } from './statusbar.js';
import { TabStrip } from './tabstrip.js';
import { TabSettings } from './tabsettings.js';
import { Ask } from './ask.js';
import { applyChrome } from './theme.js';
import { Workspace } from './workspace.js';

const neo = window.neo;
const $ = (selector) => document.querySelector(selector);
const root = document.documentElement;

const ptySessions = new Map(); // pty id → session
const earlyOutput = new Map(); // output that arrived before its session registered

const app = {
  info: null,
  config: null,
  theme: null,
  preview: null,
  boundKeys: new Set(),
  windowFocused: true,
  workspace: null,

  // ---- settings and theme -------------------------------------------------------

  setConfig(path, value) {
    return neo.config.set(path, value);
  },

  /** Choose a theme, filling the light or dark slot when following the system. */
  setTheme(id) {
    const a = app.config.appearance;
    if (!a.matchSystem) return app.setConfig('appearance.theme', id);
    const theme = findTheme(app.config, id);
    return app.setConfig(theme.dark ? 'appearance.darkTheme' : 'appearance.lightTheme', id);
  },

  /** Try a theme on without saving it; null goes back to the saved one. */
  previewTheme(theme) {
    if ((app.preview?.id || null) === (theme?.id || null)) return;
    app.preview = theme;
    app.refreshTheme();
  },

  refreshTheme() {
    app.theme = app.preview || resolveTheme(app.config, systemDark.matches);
    applyChrome(app.theme, app.config);
    for (const session of app.workspace.allSessions()) session.applyConfig(app.config, app.theme);
    statusBar.update();
  },

  applyConfig(config) {
    app.config = config;
    app.preview = null;
    app.boundKeys = new Set();
    for (const action of ACTIONS) {
      for (const key of keysFor(config, action.id)) app.boundKeys.add(normalizeAccelerator(key, app.info.isMac));
    }
    root.classList.toggle('no-statusbar', !config.appearance.statusBar);
    app.refreshTheme();
    settings.update();
    refreshUi();
  },

  // ---- what sessions report ---------------------------------------------------------

  registerPty(session) {
    ptySessions.set(session.ptyId, session);
    const early = earlyOutput.get(session.ptyId);
    if (early) {
      earlyOutput.delete(session.ptyId);
      for (const chunk of early) session.receive(chunk);
    }
  },

  unregisterPty(session) {
    ptySessions.delete(session.ptyId);
  },

  sessionChanged() {
    refreshUi();
  },

  sessionExited(session) {
    app.workspace.closePane(session, { confirm: false });
  },

  async restartSession(session) {
    const tab = app.workspace.tabOf(session);
    if (!tab) return;
    app.workspace.activateTab(tab);
    app.workspace.focusPane(session);
    await app.workspace.split('row');
    app.workspace.closePane(session, { confirm: false });
  },

  userInput(session, data) {
    app.workspace.userInput(session, data);
  },

  paneFocused(session) {
    app.workspace.paneFocused(session);
    if (findBar.isOpen && findBar.session !== session) findBar.close();
  },

  backgroundOutput(session) {
    const tab = app.workspace.tabOf(session);
    if (tab && tab !== app.workspace.activeTab && !tab.unseen) {
      tab.unseen = true;
      refreshUi();
    }
  },

  bell(session) {
    const mode = app.config.behavior.bell;
    if (mode === 'none') return;
    if (mode === 'sound') neo.beep();
    else {
      session.el.classList.remove('bell');
      void session.el.offsetWidth; // restart the flash if one is already showing
      session.el.classList.add('bell');
    }
    app.backgroundOutput(session);
  },

  commandFinished(session, finished) {
    const tab = app.workspace.tabOf(session);
    if (!tab) return;
    const away = tab !== app.workspace.activeTab || !app.windowFocused;
    if (tab !== app.workspace.activeTab) tab.attention = finished.code === 0 ? 'done' : 'failed';
    const b = app.config.behavior;
    if (away && b.notifyLongCommands && finished.duration >= b.longCommandSeconds * 1000) {
      neo.notify({
        title: finished.code === 0 ? 'Command finished' : `Command failed with exit code ${finished.code}`,
        body: `${finished.command || 'Your command'}\nTook ${formatDuration(finished.duration)}`,
        tabId: tab.id,
      });
    }
    statusBar.refreshBranch(session.cwd, true);
  },

  /** Title, detail and state for a terminal, used by tabs and the window title. */
  describe(session) {
    if (!session) return { title: 'Terminal', detail: '', tooltip: '', state: 'idle' };
    const { home } = app.info;
    const folder = folderName(session.cwd, home);
    const foreground = session.process && !isShellName(session.process) ? session.process : '';
    const busy = session.busy;
    let title = folder || session.shellName || 'Terminal';
    let detail = '';
    if (busy) {
      title = session.programTitle || foreground || session.running?.command?.split(/\s+/)[0] || title;
      detail = title === folder ? '' : folder;
    }
    let state = 'idle';
    if (session.exited) state = 'exited';
    else if (busy) state = 'running';
    else if (session.lastExit && session.lastExit.code !== 0) state = 'failed';
    const lines = [prettyPath(session.cwd, home)];
    if (session.running?.command) lines.push(`Running: ${session.running.command}`);
    else if (foreground) lines.push(`Running: ${foreground}`);
    return { title, detail, tooltip: lines.filter(Boolean).join('\n'), state };
  },

  async showPaneMenu(session) {
    app.workspace.focusPane(session);
    const tab = app.workspace.tabOf(session);
    const paneCount = tab ? app.workspace.sessionsIn(tab).length : 1;
    const choice = await neo.popupMenu([
      { id: 'copy', label: 'Copy', enabled: Boolean(session.term?.hasSelection()) },
      { id: 'paste', label: 'Paste' },
      { id: 'edit.selectAll', label: 'Select All' },
      { type: 'separator' },
      { id: 'edit.find', label: 'Find…' },
      { id: 'term.clear', label: 'Clear' },
      { type: 'separator' },
      { id: 'pane.splitRight', label: 'Split Right' },
      { id: 'pane.splitDown', label: 'Split Down' },
      { id: 'pane.zoom', label: tab?.zoomed ? 'Show All Panes' : 'Zoom Pane', enabled: paneCount > 1 },
      { type: 'separator' },
      { id: 'pane.close', label: 'Close Pane' },
    ]);
    if (choice === 'copy') neo.clipboard.write(session.term.getSelection());
    else if (choice === 'paste') session.pasteFromClipboard();
    else if (choice) app.run(choice);
    if (choice !== 'edit.find') session.focus();
  },

  /** The settings panel a tab's code-window icon opens. */
  openTabSettings(tab, anchor) {
    if (tabSettings.isOpen && tabSettings.tab === tab) tabSettings.close();
    else tabSettings.open(tab, anchor);
  },

  toast(message, { long = false } = {}) {
    const el = h('div', { class: 'toast', role: 'status' }, message);
    $('#toasts').append(el);
    setTimeout(() => el.remove(), long ? 9000 : 2200);
  },

  // ---- commands -----------------------------------------------------------------------

  run(id, arg) {
    const ws = app.workspace;
    const session = ws.activeSession;
    const typingInField = () => {
      const el = document.activeElement;
      return el && (el.tagName === 'INPUT' || el.tagName === 'SELECT') ? el : null;
    };
    const setFontSize = (size) => {
      const next = clamp(Math.round(size * 2) / 2, 8, 32);
      app.setConfig('text.fontSize', next);
      app.toast(`Text size ${next} px`);
    };

    const select = id.match(/^tab\.select(\d)$/);
    if (select) return ws.activateIndex(Number(select[1]) - 1);

    switch (id) {
      case 'window.new': return neo.window.create({ cwd: app.config.shell.newTabDirectory === 'current' ? session?.cwd : null });
      case 'window.close': return neo.window.close();
      case 'tab.new': return ws.newTab();
      case 'tab.close': return ws.closeTab();
      case 'tab.next': return ws.cycleTab(1);
      case 'tab.previous': return ws.cycleTab(-1);
      case 'tab.moveLeft': return ws.moveTab(ws.activeTab, ws.tabs.indexOf(ws.activeTab) - 1);
      case 'tab.moveRight': return ws.moveTab(ws.activeTab, ws.tabs.indexOf(ws.activeTab) + 1);
      case 'tab.rename': return ws.activeTab && tabStrip.rename(ws.activeTab);
      case 'pane.splitRight': return ws.split('row');
      case 'pane.splitDown': return ws.split('col');
      case 'pane.close': return ws.closePane();
      case 'pane.zoom': return ws.toggleZoom();
      case 'pane.broadcast': {
        ws.toggleBroadcast();
        return app.toast(ws.activeTab?.broadcast ? 'Typing goes to every pane in this tab' : 'Typing goes to one pane again');
      }
      case 'pane.focusLeft': return ws.focusDirection('left');
      case 'pane.focusRight': return ws.focusDirection('right');
      case 'pane.focusUp': return ws.focusDirection('up');
      case 'pane.focusDown': return ws.focusDirection('down');
      case 'pane.focusNext': return ws.cyclePane(1);
      case 'pane.focusPrevious': return ws.cyclePane(-1);
      case 'edit.selectAll': {
        const field = typingInField();
        if (field?.select) return field.select();
        return session?.term?.selectAll();
      }
      case 'edit.find': return findBar.open(session);
      case 'edit.findNext': return findBar.isOpen ? findBar.search() : findBar.open(session);
      case 'edit.findPrevious': return findBar.isOpen ? findBar.search({ backwards: true }) : findBar.open(session);
      case 'term.clear': {
        session?.term?.clear();
        return session?.focus();
      }
      case 'term.prevCommand':
      case 'term.nextCommand': {
        const moved = session?.jumpToCommand(id === 'term.prevCommand' ? -1 : 1);
        if (session && !moved) app.toast('No commands to jump to yet. This needs shell integration (Settings, Shell).');
        return undefined;
      }
      case 'term.scrollTop': return session?.term?.scrollToTop();
      case 'term.scrollBottom': return session?.term?.scrollToBottom();
      case 'ask.open': return ask.toggle();
      case 'palette.open': return palette.isOpen ? palette.close() : palette.open('commands');
      case 'theme.pick': return palette.open('themes');
      case 'settings.open': return arg ? settings.open(arg) : settings.togglePanel();
      case 'shortcuts.open': return settings.open('keys');
      case 'view.statusBar': return app.setConfig('appearance.statusBar', !app.config.appearance.statusBar);
      case 'font.increase': return setFontSize(app.config.text.fontSize + 1);
      case 'font.decrease': return setFontSize(app.config.text.fontSize - 1);
      case 'font.reset': return setFontSize(DEFAULT_CONFIG.text.fontSize);
      case 'config.open':
      case 'config.reveal': return neo.run(id);
      default: return undefined;
    }
  },
};

// ---- window chrome ----------------------------------------------------------------

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
let tabStrip;
let statusBar;
let palette;
let settings;
let findBar;
let tabSettings;
let ask;

const refreshUi = frameThrottle(() => {
  tabStrip.render();
  statusBar.update();
  const info = app.describe(app.workspace.activeSession);
  document.title = info.detail ? `${info.title} — ${info.detail}` : info.title;
});

function wireChrome() {
  $('#btn-new-tab').append(icon('plus', 15));
  $('#btn-palette').append(icon('search', 15));
  $('#btn-settings').append(icon('sliders', 15));
  $('#btn-new-tab').addEventListener('click', () => app.run('tab.new'));
  $('#btn-palette').addEventListener('click', () => app.run('ask.open'));
  $('#btn-settings').addEventListener('click', () => app.run('settings.open'));
  // Toolbar buttons shouldn't take keyboard focus away from the terminal.
  for (const button of document.querySelectorAll('#titlebar .icon-btn')) {
    button.addEventListener('mousedown', (event) => event.preventDefault());
  }
  // Double-click empty tab bar space for a new tab, like a browser.
  $('#tabstrip').addEventListener('dblclick', (event) => {
    if (event.target === event.currentTarget) app.run('tab.new');
  });

  // Hold ⌘ for a moment to see each tab's number.
  let hintTimer = null;
  const hideHints = () => {
    clearTimeout(hintTimer);
    root.classList.remove('show-keys');
  };
  window.addEventListener('keydown', (event) => {
    if (event.key === (app.info.isMac ? 'Meta' : 'Control') && !event.repeat) {
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => root.classList.add('show-keys'), 450);
    } else if (event.key !== 'Meta' && event.key !== 'Control') {
      hideHints();
    }
  }, true);
  window.addEventListener('keyup', hideHints, true);
  window.addEventListener('blur', hideHints);
}

// A glow window's real edge is an invisible margin away from the glowing
// frame, so these handles on the frame let you resize it where it looks
// like its edge is. While one is held, the main process moves the window's
// edge to follow the pointer.
function addResizeHandles() {
  const box = h('div', { id: 'resize-handles', 'aria-hidden': 'true' });
  for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
    const handle = h('div', { class: `rz rz-${edge}` });
    const end = () => neo.window.resizeEnd();
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      neo.window.resizeStart(edge);
    });
    handle.addEventListener('pointermove', (event) => {
      if (handle.hasPointerCapture(event.pointerId)) neo.window.resizeMove();
    });
    handle.addEventListener('pointerup', end);
    handle.addEventListener('lostpointercapture', end);
    box.append(handle);
  }
  document.body.append(box);
}

async function start() {
  const [info, config] = await Promise.all([neo.info(), neo.config.get()]);
  app.info = info;
  app.config = config;
  root.classList.toggle('mac', info.isMac);
  root.classList.toggle('glow', Boolean(info.glow));
  if (info.glow) addResizeHandles();
  root.classList.toggle('fullscreen', info.fullscreen);

  app.workspace = new Workspace(app, $('#workspace'));
  tabStrip = new TabStrip(app, app.workspace, $('#tabstrip'));
  statusBar = new StatusBar(app, $('#statusbar'));
  palette = new Palette(app, $('#palette'));
  settings = new Settings(app, $('#settings'));
  findBar = new FindBar(app);
  tabSettings = new TabSettings(app);
  ask = new Ask(app);
  app.workspace.onChange = refreshUi;
  wireChrome();
  app.applyConfig(config);

  neo.config.onChange((next) => app.applyConfig(next));
  neo.config.onError((message) => app.toast(message, { long: true }));
  systemDark.addEventListener('change', () => {
    if (app.config.appearance.matchSystem) app.refreshTheme();
  });

  neo.pty.onData((id, data) => {
    const session = ptySessions.get(id);
    if (session) session.receive(data);
    else if (earlyOutput.has(id)) earlyOutput.get(id).push(data);
    else earlyOutput.set(id, [data]);
  });
  neo.pty.onExit((id, result) => {
    earlyOutput.delete(id);
    ptySessions.get(id)?.handleExit(result);
  });
  neo.pty.onProcess((id, name) => ptySessions.get(id)?.setProcess(name));

  neo.onAction((id) => app.run(id));
  neo.onFocusTab((tabId) => {
    const tab = app.workspace.tabs.find((t) => t.id === tabId);
    if (tab) app.workspace.activateTab(tab);
  });
  neo.window.onState(({ fullscreen, focused }) => {
    root.classList.toggle('fullscreen', fullscreen);
    root.classList.toggle('window-blurred', !focused);
    app.windowFocused = focused;
    if (focused && app.workspace.activeTab) {
      app.workspace.activeTab.attention = null;
      refreshUi();
    }
  });

  if (info.isTest) window.__neo = { app, ptySessions, get ui() { return { tabStrip, statusBar, palette, settings, findBar, ask }; } };

  // A window opened by dragging a tab out of another starts with that tab.
  if (info.detached) await app.workspace.adoptTab(info.detached);
  else await app.workspace.newTab({ cwd: info.initialCwd });
  root.dataset.ready = 'true';
  if (info.configError) app.toast(info.configError, { long: true });
}

start().catch((error) => {
  root.dataset.ready = 'true';
  document.body.append(h('pre', { class: 'fatal' }, `NeoTerm couldn't start.\n\n${error?.stack || error}`));
});
