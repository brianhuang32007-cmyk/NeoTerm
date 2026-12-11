// Default settings, the action list, and small helpers shared by the main
// process and the renderer.

export const DEFAULT_CONFIG = {
  appearance: {
    theme: 'neon',
    matchSystem: false,
    lightTheme: 'daybreak',
    darkTheme: 'neon',
    glow: true, // rounded, glowing window edge (macOS)
    translucency: 0, // percent see-through, 0 to 60
    padding: 14, // px around each terminal
    dimInactivePanes: 25, // percent
    statusBar: false,
    commandMarks: true,
  },
  text: {
    fontFamily: 'Commit Mono',
    fontSize: 13.5,
    fontWeight: 400,
    fontWeightBold: 700,
    lineHeight: 1.3,
    letterSpacing: 0,
    cursorStyle: 'block', // bar | block | underline
    cursorBlink: true,
    boldIsBright: false,
    minimumContrast: 1,
  },
  shell: {
    program: '', // empty means your login shell
    args: '', // empty means a login shell (-l)
    startIn: '~',
    newTabDirectory: 'current', // current | home
    integration: true,
    prompt: true, // use NeoTerm's prompt when the shell prompt is still the stock one
    env: {},
  },
  behavior: {
    scrollback: 10000,
    copyOnSelect: false,
    optionIsMeta: false,
    naturalEditing: true,
    shiftEnterNewline: true,
    rightClick: 'menu', // menu | paste
    bell: 'visual', // visual | sound | none
    confirmClose: 'running', // running | always | never
    notifyLongCommands: true,
    longCommandSeconds: 15,
  },
  keybindings: {},
  customThemes: [],
};

// Every command NeoTerm can run. `key` is the default shortcut in Electron's
// accelerator format; an array means several shortcuts. `menu` places it in
// the app menu, which is also what makes its shortcut work.
export const ACTIONS = [
  { id: 'window.new', label: 'New Window', key: 'CmdOrCtrl+N', menu: 'shell' },
  { id: 'tab.new', label: 'New Tab', key: 'CmdOrCtrl+T', menu: 'shell' },
  { id: 'pane.splitRight', label: 'Split Right', key: 'CmdOrCtrl+D', menu: 'shell', sep: true },
  { id: 'pane.splitDown', label: 'Split Down', key: 'CmdOrCtrl+Shift+D', menu: 'shell' },
  { id: 'tab.rename', label: 'Rename Tab…', key: 'CmdOrCtrl+Shift+R', menu: 'shell', sep: true },
  { id: 'pane.broadcast', label: 'Type in All Panes', key: 'CmdOrCtrl+Alt+B', menu: 'shell', check: true },
  { id: 'pane.close', label: 'Close Pane', key: 'CmdOrCtrl+W', menu: 'shell', sep: true },
  { id: 'tab.close', label: 'Close Tab', key: 'CmdOrCtrl+Alt+W', menu: 'shell' },
  { id: 'window.close', label: 'Close Window', key: 'CmdOrCtrl+Shift+W', menu: 'shell' },

  { id: 'edit.selectAll', label: 'Select All', key: 'CmdOrCtrl+A', menu: 'edit' },
  { id: 'edit.find', label: 'Find…', key: 'CmdOrCtrl+F', menu: 'edit', sep: true },
  { id: 'edit.findNext', label: 'Find Next', key: 'CmdOrCtrl+G', menu: 'edit' },
  { id: 'edit.findPrevious', label: 'Find Previous', key: 'CmdOrCtrl+Shift+G', menu: 'edit' },
  { id: 'term.clear', label: 'Clear', key: 'CmdOrCtrl+K', menu: 'edit', sep: true },
  { id: 'term.prevCommand', label: 'Jump to Previous Command', key: 'CmdOrCtrl+Up', menu: 'edit', sep: true },
  { id: 'term.nextCommand', label: 'Jump to Next Command', key: 'CmdOrCtrl+Down', menu: 'edit' },
  { id: 'term.scrollTop', label: 'Scroll to Top', key: 'CmdOrCtrl+Home', menu: 'edit' },
  { id: 'term.scrollBottom', label: 'Scroll to Bottom', key: 'CmdOrCtrl+End', menu: 'edit' },

  { id: 'ask.open', label: 'Ask Claude About This Folder…', key: 'CmdOrCtrl+Shift+A', menu: 'view' },
  { id: 'palette.open', label: 'Command Palette…', key: 'CmdOrCtrl+Shift+P', menu: 'view' },
  { id: 'theme.pick', label: 'Change Theme…', key: 'CmdOrCtrl+Shift+T', menu: 'view' },
  { id: 'settings.open', label: 'Settings…', key: 'CmdOrCtrl+,', menu: 'app' },
  { id: 'view.statusBar', label: 'Show Status Bar', key: '', menu: 'view', check: true, sep: true },
  { id: 'pane.zoom', label: 'Zoom Pane', key: 'CmdOrCtrl+Shift+Enter', menu: 'view', check: true },
  { id: 'font.increase', label: 'Bigger Text', key: 'CmdOrCtrl+=', menu: 'view', sep: true },
  { id: 'font.decrease', label: 'Smaller Text', key: 'CmdOrCtrl+-', menu: 'view' },
  { id: 'font.reset', label: 'Default Text Size', key: 'CmdOrCtrl+0', menu: 'view' },

  { id: 'tab.next', label: 'Next Tab', key: ['Ctrl+Tab', 'CmdOrCtrl+Shift+]'], menu: 'window' },
  { id: 'tab.previous', label: 'Previous Tab', key: ['Ctrl+Shift+Tab', 'CmdOrCtrl+Shift+['], menu: 'window' },
  { id: 'tab.moveLeft', label: 'Move Tab Left', key: 'CmdOrCtrl+Alt+Shift+Left', menu: 'window' },
  { id: 'tab.moveRight', label: 'Move Tab Right', key: 'CmdOrCtrl+Alt+Shift+Right', menu: 'window' },
  { id: 'pane.focusLeft', label: 'Focus Pane on the Left', key: 'CmdOrCtrl+Alt+Left', menu: 'window', sep: true },
  { id: 'pane.focusRight', label: 'Focus Pane on the Right', key: 'CmdOrCtrl+Alt+Right', menu: 'window' },
  { id: 'pane.focusUp', label: 'Focus Pane Above', key: 'CmdOrCtrl+Alt+Up', menu: 'window' },
  { id: 'pane.focusDown', label: 'Focus Pane Below', key: 'CmdOrCtrl+Alt+Down', menu: 'window' },
  { id: 'pane.focusNext', label: 'Focus Next Pane', key: 'CmdOrCtrl+]', menu: 'window' },
  { id: 'pane.focusPrevious', label: 'Focus Previous Pane', key: 'CmdOrCtrl+[', menu: 'window' },
  ...Array.from({ length: 9 }, (_, i) => ({
    id: `tab.select${i + 1}`,
    label: i === 8 ? 'Go to Last Tab' : `Go to Tab ${i + 1}`,
    key: `CmdOrCtrl+${i + 1}`,
    menu: 'window',
    hidden: true,
  })),

  { id: 'config.open', label: 'Open Settings File', key: '', menu: 'help' },
  { id: 'config.reveal', label: 'Show Settings File in Finder', key: '', menu: 'help' },
  { id: 'shortcuts.open', label: 'Keyboard Shortcuts', key: '', menu: 'help' },
];

export const ACTION_BY_ID = Object.fromEntries(ACTIONS.map((a) => [a.id, a]));

/** Shortcuts in effect for an action: the user's override if there is one. */
export function keysFor(config, actionId) {
  const override = config?.keybindings?.[actionId];
  const value = override !== undefined ? override : ACTION_BY_ID[actionId]?.key;
  if (!value) return [];
  return (Array.isArray(value) ? value : [value]).filter((k) => typeof k === 'string' && k.trim());
}

// ---- keyboard shortcut helpers -------------------------------------------

const MOD_ORDER = ['Ctrl', 'Alt', 'Shift', 'Cmd'];

/** 'CmdOrCtrl+Shift+D' → 'Shift+Cmd+D' on a Mac. Used to compare shortcuts. */
export function normalizeAccelerator(accelerator, isMac = true) {
  const parts = String(accelerator).split('+').map((p) => p.trim()).filter(Boolean);
  if (accelerator.endsWith('++') || accelerator === '+') parts.push('Plus');
  const mods = new Set();
  let key = '';
  for (const part of parts) {
    const p = part.toLowerCase();
    if (p === 'cmdorctrl' || p === 'commandorcontrol') mods.add(isMac ? 'Cmd' : 'Ctrl');
    else if (p === 'cmd' || p === 'command' || p === 'meta' || p === 'super') mods.add('Cmd');
    else if (p === 'ctrl' || p === 'control') mods.add('Ctrl');
    else if (p === 'alt' || p === 'option') mods.add('Alt');
    else if (p === 'shift') mods.add('Shift');
    else key = part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1).toLowerCase();
  }
  if (key === 'Return') key = 'Enter';
  if (key === 'Esc') key = 'Escape';
  if (key === 'Plus') key = '=';
  return [...MOD_ORDER.filter((m) => mods.has(m)), key].join('+');
}

const CODE_TO_KEY = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', Space: 'Space', Enter: 'Enter',
  Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Escape: 'Escape', ArrowLeft: 'Left',
  ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Home: 'Home', End: 'End',
  PageUp: 'Pageup', PageDown: 'Pagedown', NumpadEnter: 'Enter',
};

/** A keydown event → the same normalized form, or '' for a bare modifier. */
export function acceleratorFromEvent(event) {
  const code = event.code || '';
  let key = '';
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code;
  else if (CODE_TO_KEY[code]) key = CODE_TO_KEY[code];
  if (!key) return '';
  const mods = [];
  if (event.ctrlKey) mods.push('Ctrl');
  if (event.altKey) mods.push('Alt');
  if (event.shiftKey) mods.push('Shift');
  if (event.metaKey) mods.push('Cmd');
  return [...mods, key].join('+');
}

const KEY_SYMBOLS = {
  Left: '←', Right: '→', Up: '↑', Down: '↓', Enter: '↩', Tab: '⇥', Backspace: '⌫', Delete: '⌦',
  Escape: 'esc', Space: 'space', Home: '↖', End: '↘', Pageup: '⇞', Pagedown: '⇟',
};

/** 'Shift+Cmd+D' → '⇧⌘D' on a Mac, 'Ctrl+Shift+D' elsewhere. */
export function formatAccelerator(accelerator, isMac = true) {
  if (!accelerator) return '';
  const parts = normalizeAccelerator(accelerator, isMac).split('+');
  const key = parts.pop();
  if (!isMac) return [...parts, key].join('+');
  const symbols = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Cmd: '⌘' };
  return parts.map((m) => symbols[m]).join('') + (KEY_SYMBOLS[key] || key);
}

// ---- config helpers -------------------------------------------------------

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function deepMerge(base, extra) {
  if (!isObject(base) || !isObject(extra)) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    out[key] = isObject(value) && isObject(base[key]) ? deepMerge(base[key], value) : value;
  }
  return out;
}

export function getPath(obj, path) {
  return path.split('.').reduce((o, key) => (o == null ? undefined : o[key]), obj);
}

export function setPath(obj, path, value) {
  const keys = path.split('.');
  const out = isObject(obj) ? { ...obj } : {};
  let node = out;
  keys.forEach((key, i) => {
    if (i === keys.length - 1) {
      if (value === undefined) delete node[key];
      else node[key] = value;
    } else {
      node[key] = isObject(node[key]) ? { ...node[key] } : {};
      node = node[key];
    }
  });
  return out;
}

/** Only what differs from the defaults, so the settings file stays short. */
export function diffFromDefaults(config, defaults = DEFAULT_CONFIG) {
  const out = {};
  for (const [key, value] of Object.entries(config || {})) {
    const def = defaults?.[key];
    if (isObject(value) && isObject(def) && key !== 'keybindings' && key !== 'env') {
      const sub = diffFromDefaults(value, def);
      if (Object.keys(sub).length) out[key] = sub;
    } else if (JSON.stringify(value) !== JSON.stringify(def)) {
      out[key] = value;
    }
  }
  return out;
}

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const oneOf = (value, options, fallback) => (options.includes(value) ? value : fallback);

/** Merge user settings over the defaults and keep every value in range. */
export function sanitizeConfig(raw) {
  const d = DEFAULT_CONFIG;
  const c = deepMerge(d, isObject(raw) ? raw : {});
  const a = c.appearance;
  a.translucency = clamp(a.translucency, 0, 60, d.appearance.translucency);
  a.padding = clamp(a.padding, 0, 48, d.appearance.padding);
  a.dimInactivePanes = clamp(a.dimInactivePanes, 0, 60, d.appearance.dimInactivePanes);
  for (const key of ['matchSystem', 'glow', 'statusBar', 'commandMarks']) a[key] = Boolean(a[key]);
  for (const key of ['theme', 'lightTheme', 'darkTheme']) a[key] = String(a[key] || d.appearance[key]);

  const t = c.text;
  t.fontFamily = String(t.fontFamily || d.text.fontFamily).replace(/["';{}]/g, '').slice(0, 80);
  t.fontSize = clamp(t.fontSize, 8, 32, d.text.fontSize);
  t.fontWeight = clamp(t.fontWeight, 100, 900, d.text.fontWeight);
  t.fontWeightBold = clamp(t.fontWeightBold, 100, 900, d.text.fontWeightBold);
  t.lineHeight = clamp(t.lineHeight, 1, 2, d.text.lineHeight);
  t.letterSpacing = clamp(t.letterSpacing, -2, 6, d.text.letterSpacing);
  t.cursorStyle = oneOf(t.cursorStyle, ['bar', 'block', 'underline'], d.text.cursorStyle);
  t.cursorBlink = Boolean(t.cursorBlink);
  t.boldIsBright = Boolean(t.boldIsBright);
  t.minimumContrast = clamp(t.minimumContrast, 1, 7, d.text.minimumContrast);

  const s = c.shell;
  s.program = String(s.program || '');
  s.args = Array.isArray(s.args) ? s.args.map(String).join(' ') : String(s.args || '');
  s.startIn = String(s.startIn || '~');
  s.newTabDirectory = oneOf(s.newTabDirectory, ['current', 'home'], d.shell.newTabDirectory);
  s.integration = Boolean(s.integration);
  s.prompt = Boolean(s.prompt);
  s.env = isObject(s.env) ? s.env : {};

  const b = c.behavior;
  b.scrollback = Math.round(clamp(b.scrollback, 0, 1000000, d.behavior.scrollback));
  for (const key of ['copyOnSelect', 'optionIsMeta', 'naturalEditing', 'shiftEnterNewline', 'notifyLongCommands']) {
    b[key] = Boolean(b[key]);
  }
  b.rightClick = oneOf(b.rightClick, ['menu', 'paste'], d.behavior.rightClick);
  b.bell = oneOf(b.bell, ['visual', 'sound', 'none'], d.behavior.bell);
  b.confirmClose = oneOf(b.confirmClose, ['running', 'always', 'never'], d.behavior.confirmClose);
  b.longCommandSeconds = clamp(b.longCommandSeconds, 1, 3600, d.behavior.longCommandSeconds);

  c.keybindings = isObject(c.keybindings) ? c.keybindings : {};
  c.customThemes = Array.isArray(c.customThemes) ? c.customThemes.filter(isObject) : [];
  return c;
}

export const SHELL_NAMES = ['zsh', 'bash', 'fish', 'sh', 'dash', 'ksh', 'tcsh', 'csh', 'nu', 'pwsh', 'xonsh', 'elvish', 'login'];

/** '-zsh' or '/bin/zsh' → 'zsh'. */
export function processName(name) {
  return String(name || '').split('/').pop().replace(/^-/, '');
}

export function isShellName(name) {
  return SHELL_NAMES.includes(processName(name));
}
