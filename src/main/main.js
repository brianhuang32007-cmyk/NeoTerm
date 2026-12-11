// NeoTerm main process: windows, the app menu, settings, and the bridge
// between each window and its shell processes.

import {
  BrowserWindow, Menu, Notification, app, clipboard, dialog, ipcMain, nativeTheme, screen, session, shell,
} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigStore } from './config.js';
import { buildAppMenu } from './menu.js';
import { PtyManager, defaultShell, normalizeRepo } from './pty.js';
import { AskManager } from './ask.js';
import { resolveTheme } from '../shared/themes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const isMac = process.platform === 'darwin';
const isTest = Boolean(process.env.NEOTERM_TEST);
const isDev = !app.isPackaged;
const GLOW_MARGIN = 24; // px of empty space around a glow window, as --glow-margin

// Automated tests run in a window that never appears or takes focus, so they
// can't interrupt whoever is using the computer. NEOTERM_TEST_SHOW=1 shows it.
const testHidden = isTest && process.env.NEOTERM_TEST_SHOW !== '1';

if (isTest && process.env.NEOTERM_USER_DATA) app.setPath('userData', process.env.NEOTERM_USER_DATA);
if (isTest && isMac) {
  try {
    app.setActivationPolicy('accessory'); // no Dock icon, never becomes the active app
  } catch {
    // Too early on some versions; repeated once the app is ready.
  }
}

// A second launch opens a new window in the app that's already running.
if (!isTest && !app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const store = new ConfigStore();
const ptys = new PtyManager({
  // Shells read these files directly, so they can't live inside the app archive.
  integrationDir: path.join(here, 'shell-integration').replace('app.asar', 'app.asar.unpacked'),
  appVersion: app.getVersion(),
  locale: 'en-US',
  isPackaged: app.isPackaged,
});
const asks = new AskManager();
const windowInfo = new Map(); // webContents.id → { cwd }
let stateFile = null;
let savedBounds = null;

// ---- theme and window appearance ------------------------------------------

function currentTheme() {
  return resolveTheme(store.get(), nativeTheme.shouldUseDarkColors);
}

function applyAppearance() {
  const config = store.get();
  // Native menus, the title bar buttons and the blur material follow the theme
  // unless the user asked to follow the system instead.
  if (config.appearance.matchSystem) {
    nativeTheme.themeSource = 'system';
  } else {
    nativeTheme.themeSource = resolveTheme(config, true).dark ? 'dark' : 'light';
  }
  const theme = currentTheme();
  const translucent = config.appearance.translucency > 0;
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.neoGlow) continue; // stays transparent; the page paints everything
    if (isMac) win.setVibrancy(translucent ? 'under-window' : null);
    win.setBackgroundColor(translucent && isMac ? '#00000000' : theme.background);
  }
}

// ---- window state ------------------------------------------------------------

function loadState() {
  stateFile = path.join(app.getPath('userData'), 'window-state.json');
  try {
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const b = state.bounds;
    if (b && [b.x, b.y, b.width, b.height].every(Number.isFinite)) savedBounds = b;
  } catch {
    savedBounds = null;
  }
}

function saveState(win) {
  if (isTest || !stateFile || win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return;
  savedBounds = win.getNormalBounds();
  try {
    fs.writeFileSync(stateFile, JSON.stringify({ bounds: savedBounds }));
  } catch {
    // Not worth interrupting anyone over.
  }
}

function boundsForNewWindow() {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isFullScreen()) {
    // Step each new window down and right so it doesn't hide the last one.
    const b = focused.getNormalBounds();
    return { x: b.x + 28, y: b.y + 28, width: b.width, height: b.height };
  }
  if (savedBounds) {
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return savedBounds.x < a.x + a.width - 80 && savedBounds.x + savedBounds.width > a.x + 80
        && savedBounds.y < a.y + a.height - 80 && savedBounds.y >= a.y - 10;
    });
    if (visible) return savedBounds;
  }
  return { width: 980, height: 640 };
}

// ---- windows ------------------------------------------------------------------

/** Fade a window in over ~180 ms (eased) instead of popping onto the screen. */
function fadeInWindow(win) {
  win.setOpacity(0);
  const started = Date.now();
  const step = () => {
    if (win.isDestroyed()) return;
    const t = Math.min(1, (Date.now() - started) / 180);
    win.setOpacity(1 - (1 - t) ** 3);
    if (t < 1) setTimeout(step, 12);
  };
  setTimeout(step, 12);
}

// A tab being dragged out into its own window: source window id → state.
const tearOffs = new Map();

function followCursor(win, grab) {
  if (!win || win.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  win.setPosition(Math.round(p.x - grab.x), Math.round(p.y - grab.y));
}

/**
 * detached: a tab dragged out of another window, to rebuild here (see
 * workspace.adoptTab). bounds: where to put the window. fadeIn: appear by
 * fading in rather than popping. focus: false shows it without taking focus
 * (it is still being dragged).
 */
function createWindow({ cwd, bounds, detached = null, fadeIn = false, focus = true } = {}) {
  const config = store.get();
  const theme = currentTheme();
  const translucent = config.appearance.translucency > 0 && isMac;

  // Glow mode draws its own rounded, glowing edge, so the window itself is
  // fully transparent with no native shadow. The edge needs a margin of empty
  // space around the app for the glow to spread into (GLOW_MARGIN, matching
  // --glow-margin in app.css), and the window buttons move inside it.
  const glow = isMac && config.appearance.glow;
  const win = new BrowserWindow({
    ...(bounds || boundsForNewWindow()),
    minWidth: 460,
    minHeight: 300,
    show: false,
    title: 'NeoTerm',
    titleBarStyle: isMac ? (glow ? 'hidden' : 'hiddenInset') : 'default',
    trafficLightPosition: glow ? { x: GLOW_MARGIN + 20, y: GLOW_MARGIN + 18 } : { x: 15, y: 14 },
    transparent: glow,
    hasShadow: !glow,
    backgroundColor: glow || translucent ? '#00000000' : theme.background,
    vibrancy: translucent && !glow ? 'under-window' : undefined,
    visualEffectState: 'active',
    webPreferences: {
      preload: path.join(here, '../preload/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: !isTest,
    },
  });
  win.neoGlow = glow;
  const contents = win.webContents;
  windowInfo.set(contents.id, { cwd: cwd || null, detached });

  win.once('ready-to-show', () => {
    if (testHidden) return;
    if (fadeIn) fadeInWindow(win);
    if (isTest || !focus) win.showInactive();
    else win.show();
  });

  // The window only ever shows our own page. Links open in the browser.
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });

  const sendState = () => {
    if (contents.isDestroyed()) return;
    contents.send('window:state', { fullscreen: win.isFullScreen(), focused: win.isFocused() });
  };
  win.on('enter-full-screen', sendState);
  win.on('leave-full-screen', sendState);
  win.on('focus', sendState);
  win.on('blur', sendState);

  let boundsTimer = null;
  const boundsChanged = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => saveState(win), 400);
  };
  win.on('resize', boundsChanged);
  win.on('move', boundsChanged);

  win.on('close', (event) => {
    if (win.neoConfirmedClose || isTest) return;
    const mode = store.get().behavior.confirmClose;
    const busy = ptys.busyProcesses(contents);
    if (mode === 'never' || (mode === 'running' && !busy.length)) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Close Window', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      message: busy.length ? `Close this window while ${describeProcesses(busy)}?` : 'Close this window?',
      detail: 'Anything running in its terminals will be stopped.',
    });
    if (choice === 1) event.preventDefault();
  });

  win.on('closed', () => {
    clearTimeout(boundsTimer);
    ptys.killForWebContents(contents);
    asks.stopForWebContents(contents);
    windowInfo.delete(contents.id);
  });

  win.loadFile(path.join(here, '../renderer/index.html'));
  return win;
}

function describeProcesses(names) {
  const unique = [...new Set(names)];
  if (unique.length === 1) return `${unique[0]} is running`;
  if (unique.length === 2) return `${unique[0]} and ${unique[1]} are running`;
  return `${unique[0]}, ${unique[1]} and ${unique.length - 2} more are running`;
}

function openExternal(url) {
  try {
    const { protocol } = new URL(url);
    if (['http:', 'https:', 'mailto:'].includes(protocol)) shell.openExternal(url);
  } catch {
    // Not a URL we open.
  }
}

/** Moves the held edge of a glow window to where the cursor is now. */
function followResize(win) {
  const r = win?.neoResize;
  if (!r || win.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  const { edge, bounds: b, min: [minW, minH] } = r;
  const dx = p.x - r.start.x;
  const dy = p.y - r.start.y;
  let { x, y, width, height } = b;
  if (edge.includes('e')) width = Math.max(minW, b.width + dx);
  if (edge.includes('s')) height = Math.max(minH, b.height + dy);
  if (edge.includes('w')) {
    width = Math.max(minW, b.width - dx);
    x = b.x + b.width - width;
  }
  if (edge.includes('n')) {
    height = Math.max(minH, b.height - dy);
    y = b.y + b.height - height;
  }
  win.setBounds({ x, y, width, height });
}

/** A window's dragged-in tab, handed over once. */
function takeDetached(id) {
  const info = windowInfo.get(id);
  const detached = info?.detached || null;
  if (info) info.detached = null;
  return detached;
}

function windowFor(event) {
  return BrowserWindow.fromWebContents(event.sender);
}

// ---- actions from the menu -----------------------------------------------------

function runAction(id) {
  const win = BrowserWindow.getFocusedWindow();
  if (id === 'window.new') return void createWindow();
  if (id === 'config.open') return void shell.openPath(store.ensureFile());
  if (id === 'config.reveal') return void shell.showItemInFolder(store.ensureFile());
  if (!win) {
    // Mac apps stay open with no windows; most commands then mean "open one".
    if (id === 'tab.new' || id === 'settings.open' || id === 'palette.open') {
      const created = createWindow();
      if (id !== 'tab.new') created.webContents.once('did-finish-load', () => created.webContents.send('app:action', id));
    }
    return;
  }
  win.webContents.send('app:action', id);
}

function rebuildMenu() {
  Menu.setApplicationMenu(buildAppMenu({ config: store.get(), run: runAction, isMac, isDev, appName: app.name }));
}

function broadcast(channel, ...payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) win.webContents.send(channel, ...payload);
  }
}

// ---- git branch, read from disk so the status bar never starts a process -------

function gitBranch(dir) {
  try {
    let current = path.resolve(dir);
    for (let i = 0; i < 64; i++) {
      const dotGit = path.join(current, '.git');
      let gitDir = null;
      const stat = fs.statSync(dotGit, { throwIfNoEntry: false });
      if (stat?.isDirectory()) gitDir = dotGit;
      else if (stat?.isFile()) {
        const pointer = fs.readFileSync(dotGit, 'utf8').trim().replace(/^gitdir:\s*/, '');
        gitDir = path.isAbsolute(pointer) ? pointer : path.join(current, pointer);
      }
      if (gitDir) {
        const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
        return head.startsWith('ref: refs/heads/') ? head.slice(16) : head.slice(0, 7);
      }
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  } catch {
    // Unreadable directory: treat as "not a repository".
  }
  return null;
}

// ---- messages from windows ---------------------------------------------------------

function registerIpc() {
  ipcMain.handle('app:info', (event) => ({
    platform: process.platform,
    isMac,
    isDev,
    isTest,
    version: app.getVersion(),
    home: os.homedir(),
    configFile: store.file,
    configError: store.error,
    defaultShell: defaultShell(),
    initialCwd: windowInfo.get(event.sender.id)?.cwd || null,
    detached: takeDetached(event.sender.id),
    fullscreen: windowFor(event)?.isFullScreen() || false,
    glow: Boolean(windowFor(event)?.neoGlow),
  }));

  ipcMain.handle('config:get', () => store.get());
  ipcMain.handle('config:set', (_event, keyPath, value) => {
    if (typeof keyPath === 'string' && keyPath) store.set(keyPath, value);
    return store.get();
  });
  ipcMain.handle('config:reset', (_event, keyPath) => {
    store.reset(typeof keyPath === 'string' ? keyPath : undefined);
    return store.get();
  });

  ipcMain.handle('pty:create', (event, options) => ptys.create(event.sender, store.get(), options || {}));
  ipcMain.on('pty:write', (_event, id, data) => ptys.write(id, String(data)));
  ipcMain.on('pty:resize', (_event, id, cols, rows) => ptys.resize(id, cols, rows));
  ipcMain.on('pty:ack', (_event, id, count) => ptys.ack(id, Number(count) || 0));
  ipcMain.on('pty:kill', (_event, id) => ptys.kill(id));
  ipcMain.handle('pty:cwd', (_event, id) => ptys.cwd(id));
  ipcMain.handle('pty:process', (_event, id) => ptys.foregroundProcess(id));
  // Dragging a tab out: park its shells, open a window under the cursor
  // that will adopt them, and keep it under the cursor until let go.
  ipcMain.handle('tab:tear-off', (event, payload, grab) => {
    const source = windowFor(event);
    if (!source || !payload?.tree) return { ok: false };
    const ids = [];
    const collect = (node) => (node.pane ? node.pane.ptyId != null && ids.push(Number(node.pane.ptyId)) : (collect(node.a), collect(node.b)));
    collect(payload.tree);
    ptys.hold(ids, event.sender);
    const g = { x: Number(grab?.x) || 0, y: Number(grab?.y) || 0 };
    const p = screen.getCursorScreenPoint();
    const [width, height] = source.getSize();
    const win = createWindow({
      bounds: { x: Math.round(p.x - g.x), y: Math.round(p.y - g.y), width, height },
      detached: payload, fadeIn: true, focus: false,
    });
    tearOffs.set(event.sender.id, { win, grab: g });
    return { ok: true };
  });
  ipcMain.on('tab:tear-off-move', (event) => {
    const t = tearOffs.get(event.sender.id);
    if (t) followCursor(t.win, t.grab);
  });
  ipcMain.on('tab:tear-off-end', (event) => {
    const t = tearOffs.get(event.sender.id);
    tearOffs.delete(event.sender.id);
    if (!t || t.win.isDestroyed()) return;
    followCursor(t.win, t.grab);
    if (!isTest) {
      if (t.win.isVisible()) t.win.focus();
      else t.win.once('show', () => t.win.focus());
    }
  });
  ipcMain.handle('pty:adopt', (event, id) => ptys.adopt(Number(id), event.sender));

  // Ask: a question about a folder, answered by the Claude Code CLI.
  ipcMain.on('ask:start', (event, options) => {
    const o = options || {};
    if (typeof o.id !== 'string' || typeof o.prompt !== 'string' || !o.prompt.trim()) return;
    asks.start(event.sender, {
      id: o.id.slice(0, 64), prompt: o.prompt.slice(0, 20000),
      cwd: typeof o.cwd === 'string' ? o.cwd : null, sessionId: typeof o.sessionId === 'string' ? o.sessionId : null,
    });
  });
  ipcMain.on('ask:stop', (_event, id) => asks.stop(String(id)));

  // Tab settings: check a repo link, then point each of the tab's shells at it.
  ipcMain.handle('tab:set-repo', (_event, ids, repo) => {
    const result = normalizeRepo(repo);
    if (result.error) return result;
    for (const id of Array.isArray(ids) ? ids : []) ptys.setRepo(Number(id), result.url);
    return result;
  });

  ipcMain.handle('git:branch', (_event, dir) => (typeof dir === 'string' && dir ? gitBranch(dir) : null));

  ipcMain.handle('clipboard:read', () => clipboard.readText());
  ipcMain.on('clipboard:write', (_event, text) => clipboard.writeText(String(text)));

  ipcMain.on('shell:open-external', (_event, url) => openExternal(String(url)));
  ipcMain.on('app:beep', () => shell.beep());
  ipcMain.on('app:run', (_event, id) => {
    if (['window.new', 'config.open', 'config.reveal'].includes(id)) runAction(id);
  });

  ipcMain.on('window:new', (_event, options) => createWindow({ cwd: options?.cwd }));
  ipcMain.on('window:close', (event, options) => {
    const win = windowFor(event);
    if (!win) return;
    if (options?.confirmed) win.neoConfirmedClose = true;
    win.close();
  });
  // While a shortcut is being recorded, key presses must reach the page
  // instead of triggering the menu.
  // Resizing a glow window from its visible edge. The real window edge, where
  // macOS lets you resize, is GLOW_MARGIN outside the glowing frame, so the
  // page puts handles on the frame. While one is held, each pointer move from
  // the page moves the window's edge to follow the cursor's position on
  // screen (read here, so the window moving under the pointer can't skew it).
  ipcMain.on('window:resize-start', (event, edge) => {
    const win = windowFor(event);
    if (!win || !win.neoGlow || win.isFullScreen() || !/^(n|s|e|w|ne|nw|se|sw)$/.test(String(edge))) return;
    win.neoResize = { edge, start: screen.getCursorScreenPoint(), bounds: win.getBounds(), min: win.getMinimumSize() };
  });
  ipcMain.on('window:resize-move', (event) => followResize(windowFor(event)));
  ipcMain.on('window:resize-end', (event) => {
    // Chromium merges quick pointer moves, so the last one before the button
    // comes up can be dropped: catch up to the cursor once more on release.
    const win = windowFor(event);
    followResize(win);
    if (win) win.neoResize = null;
  });

  ipcMain.on('window:menu-shortcuts', (event, enabled) => event.sender.setIgnoreMenuShortcuts(!enabled));

  ipcMain.handle('dialog:confirm', async (event, options) => {
    if (isTest) return true;
    const { response } = await dialog.showMessageBox(windowFor(event), {
      type: 'question',
      buttons: [String(options?.confirmLabel || 'OK'), 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      message: String(options?.message || ''),
      detail: options?.detail ? String(options.detail) : undefined,
    });
    return response === 0;
  });

  ipcMain.handle('menu:popup', (event, items) => new Promise((resolve) => {
    let chosen = null;
    const convert = (list, depth = 0) => (Array.isArray(list) ? list : []).map((item) => {
      if (item.type === 'separator') return { type: 'separator' };
      if (Array.isArray(item.submenu) && depth < 2) {
        return { label: String(item.label), submenu: convert(item.submenu, depth + 1) };
      }
      return {
        label: String(item.label),
        type: item.type === 'checkbox' ? 'checkbox' : 'normal',
        checked: Boolean(item.checked),
        enabled: item.enabled !== false,
        click: () => {
          chosen = item.id;
        },
      };
    });
    const template = convert(items);
    // The click handler runs just after the menu closes, so wait a beat.
    Menu.buildFromTemplate(template).popup({
      window: windowFor(event),
      callback: () => setTimeout(() => resolve(chosen), 60),
    });
  }));

  ipcMain.on('notify', (event, options) => {
    if (isTest || !Notification.isSupported()) return;
    const win = windowFor(event);
    const notification = new Notification({
      title: String(options?.title || 'NeoTerm'),
      body: String(options?.body || ''),
    });
    notification.on('click', () => {
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      if (options?.tabId) win.webContents.send('app:focus-tab', options.tabId);
    });
    notification.show();
  });
}

// ---- startup ---------------------------------------------------------------------

app.on('second-instance', () => createWindow());

app.whenReady().then(() => {
  if (isTest && isMac) app.setActivationPolicy('accessory');
  ptys.options.locale = app.getLocale();
  ptys.options.tabEnvDir = path.join(app.getPath('userData'), 'tab-env');
  store.load();
  store.watch();
  loadState();

  // The page asks for two things: the list of installed fonts, and nothing else.
  const allowed = new Set(['local-fonts']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

  registerIpc();
  applyAppearance();
  rebuildMenu();

  let lastKeys = JSON.stringify(store.get().keybindings);
  let lastStatusBar = store.get().appearance.statusBar;
  store.on('change', (config) => {
    applyAppearance();
    broadcast('config:changed', config);
    const keys = JSON.stringify(config.keybindings);
    if (keys !== lastKeys || config.appearance.statusBar !== lastStatusBar) {
      lastKeys = keys;
      lastStatusBar = config.appearance.statusBar;
      rebuildMenu();
    }
  });
  store.on('error', (message) => broadcast('config:error', message));
  nativeTheme.on('updated', () => {
    if (store.get().appearance.matchSystem) applyAppearance();
  });

  if (isMac) {
    app.setAboutPanelOptions({ applicationName: 'NeoTerm', applicationVersion: app.getVersion(), version: '' });
    app.dock?.setMenu(Menu.buildFromTemplate([{ label: 'New Window', click: () => createWindow() }]));
  }

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // Installed Mac apps stay open with no windows. From `npm start` it's
  // friendlier to exit so the command returns.
  if (!isMac || isDev || isTest) app.quit();
});

app.on('will-quit', () => {
  ptys.killAll();
  store.close();
});
