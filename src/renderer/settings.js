// The settings panel. It opens beside the terminal rather than over it, so
// every change shows on your real terminal as you make it.

import {
  ACTIONS, DEFAULT_CONFIG, acceleratorFromEvent, formatAccelerator, getPath, keysFor, normalizeAccelerator,
} from '../shared/defaults.js';
import { ANSI_NAMES, allThemes, findTheme } from '../shared/themes.js';
import { BUNDLED_FONTS, SYSTEM_MONO, fontStack, systemMonospaceFonts } from './fonts.js';
import { h, icon } from './lib/util.js';

const SECTIONS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'text', label: 'Text' },
  { id: 'shell', label: 'Shell' },
  { id: 'behavior', label: 'Behavior' },
  { id: 'keys', label: 'Shortcuts' },
];

const MENU_TITLES = { app: 'App', shell: 'Shell', edit: 'Edit', view: 'View', window: 'Window', help: 'Help' };

// Shortcuts macOS or the Edit menu already own.
const RESERVED = new Set(['Cmd+C', 'Cmd+V', 'Cmd+X', 'Cmd+Z', 'Shift+Cmd+Z', 'Cmd+Q', 'Cmd+H', 'Alt+Cmd+H', 'Cmd+M']);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export class Settings {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.section = 'appearance';
    this.editingTheme = null; // id of the custom theme open in the color editor
    this.updaters = [];
    this.recording = null;

    this.nav = h('div', { class: 'settings-nav', role: 'tablist', 'aria-label': 'Settings sections' });
    this.body = h('div', { class: 'settings-body' });
    el.append(
      h('div', { class: 'settings-head' },
        h('h2', {}, 'Settings'),
        h('button', { class: 'icon-btn', title: 'Close settings (esc)', 'aria-label': 'Close settings', onclick: () => this.close() }, icon('x', 14))),
      this.nav,
      this.body,
      h('div', { class: 'settings-foot' },
        h('button', { class: 'btn', onclick: () => window.neo.run('config.open') }, 'Open settings file'),
        h('button', { class: 'btn quiet', onclick: () => this.resetAll() }, 'Reset all settings')),
    );
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.recording && !event.defaultPrevented) {
        event.preventDefault();
        this.close();
      }
    });
  }

  get isOpen() {
    return !this.el.hidden;
  }

  open(section) {
    if (section && SECTIONS.some((s) => s.id === section)) {
      this.section = section;
      this.editingTheme = null;
    }
    this.el.hidden = false;
    document.documentElement.classList.add('settings-open');
    this.render();
  }

  close() {
    if (!this.isOpen) return;
    this.stopRecording();
    this.el.hidden = true;
    document.documentElement.classList.remove('settings-open');
    this.app.previewTheme(null);
    this.app.workspace.activeSession?.focus();
  }

  // Not named toggle: that name is the switch control builder further down,
  // which would replace this method.
  togglePanel(section) {
    if (this.isOpen && (!section || section === this.section)) this.close();
    else this.open(section);
  }

  async resetAll() {
    const ok = await window.neo.confirm({
      message: 'Reset all settings?',
      detail: 'Themes you made, shortcuts and every other setting go back to how NeoTerm shipped.',
      confirmLabel: 'Reset Settings',
    });
    if (ok) {
      this.editingTheme = null;
      await window.neo.config.reset();
    }
  }

  /** Settings changed (here, in another window, or in the file). */
  update() {
    if (!this.isOpen) return;
    const themesKey = JSON.stringify([this.app.config.customThemes, this.app.config.keybindings]);
    if (themesKey !== this.structureKey && !this.el.contains(document.activeElement?.closest?.('.color-well, .theme-name-input') || null)) {
      this.render();
      return;
    }
    for (const fn of this.updaters) fn(this.app.config);
  }

  render() {
    this.stopRecording();
    this.updaters = [];
    this.structureKey = JSON.stringify([this.app.config.customThemes, this.app.config.keybindings]);
    this.nav.replaceChildren(...SECTIONS.map((section) => h('button', {
      class: 'settings-tab', role: 'tab', 'aria-selected': String(section.id === this.section),
      onclick: () => {
        this.section = section.id;
        this.editingTheme = null;
        this.app.previewTheme(null);
        this.render();
      },
    }, section.label)));
    const scroll = this.body.scrollTop;
    const builders = {
      appearance: () => (this.editingTheme ? this.themeEditor() : this.appearance()),
      text: () => this.text(),
      shell: () => this.shell(),
      behavior: () => this.behavior(),
      keys: () => this.keys(),
    };
    this.body.replaceChildren(...builders[this.section]());
    this.body.scrollTop = this.keepScroll ? scroll : 0;
    this.keepScroll = false;
    for (const fn of this.updaters) fn(this.app.config);
  }

  set(path, value) {
    this.app.setConfig(path, value);
  }

  // ---- building blocks ---------------------------------------------------------

  /** A labelled row. `path` adds a reset button that appears once changed. */
  row(label, control, { hint, path, stacked = false } = {}) {
    const reset = path ? h('button', {
      class: 'reset-btn', title: 'Back to default', 'aria-label': `Reset ${label} to default`, hidden: true,
      onclick: () => window.neo.config.reset(path),
    }, icon('reset', 13)) : null;
    if (path) {
      this.updaters.push((config) => {
        reset.hidden = same(getPath(config, path), getPath(DEFAULT_CONFIG, path));
      });
    }
    return h('div', { class: `field${stacked ? ' stacked' : ''}` },
      h('div', { class: 'field-text' },
        h('div', { class: 'field-label' }, label, reset),
        hint ? h('div', { class: 'field-hint' }, hint) : null),
      h('div', { class: 'field-control' }, control));
  }

  slider(path, { min, max, step, format = String }) {
    const value = h('output', { class: 'slider-value' });
    const input = h('input', {
      type: 'range', min: String(min), max: String(max), step: String(step),
      oninput: () => {
        value.textContent = format(Number(input.value));
        this.set(path, Number(input.value));
      },
    });
    this.updaters.push((config) => {
      const current = getPath(config, path);
      if (document.activeElement !== input || Number(input.value) !== current) input.value = String(current);
      value.textContent = format(current);
    });
    return h('div', { class: 'slider' }, input, value);
  }

  toggle(path, label) {
    const input = h('input', {
      type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': label,
      onchange: () => this.set(path, input.checked),
    });
    this.updaters.push((config) => {
      input.checked = Boolean(getPath(config, path));
    });
    return input;
  }

  segmented(path, options) {
    const buttons = options.map((option) => h('button', {
      class: 'seg', 'aria-pressed': 'false', onclick: () => this.set(path, option.value),
    }, option.label));
    this.updaters.push((config) => {
      const current = getPath(config, path);
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(options[i].value === current)));
    });
    return h('div', { class: 'segmented', role: 'group' }, buttons);
  }

  select(path, options, { numeric = false } = {}) {
    const input = h('select', {
      class: 'select',
      onchange: () => this.set(path, numeric ? Number(input.value) : input.value),
    }, options.map((option) => h('option', { value: String(option.value) }, option.label)));
    this.updaters.push((config) => {
      input.value = String(getPath(config, path));
    });
    return input;
  }

  textField(path, { placeholder = '', label }) {
    const input = h('input', {
      class: 'text-input', type: 'text', placeholder, spellcheck: false, autocomplete: 'off', 'aria-label': label,
      onchange: () => this.set(path, input.value.trim()),
      onkeydown: (event) => {
        if (event.key === 'Enter') input.blur();
      },
    });
    this.updaters.push((config) => {
      if (document.activeElement !== input) input.value = getPath(config, path) ?? '';
    });
    return input;
  }

  numberField(path, { min, max, step = 1, label }) {
    const input = h('input', {
      class: 'text-input number', type: 'number', min: String(min), max: String(max), step: String(step), 'aria-label': label,
      onchange: () => {
        if (input.value !== '') this.set(path, Number(input.value));
      },
      onkeydown: (event) => {
        if (event.key === 'Enter') input.blur();
      },
    });
    this.updaters.push((config) => {
      if (document.activeElement !== input) input.value = String(getPath(config, path));
    });
    return input;
  }

  // ---- Appearance --------------------------------------------------------------

  appearance() {
    const { app } = this;
    const config = app.config;
    const themes = allThemes(config);

    const gallery = h('div', { class: 'theme-grid' }, themes.map((theme) => this.themeCard(theme)));
    gallery.addEventListener('mouseleave', () => {
      clearTimeout(this.previewTimer);
      app.previewTheme(null);
    });
    this.updaters.push((cfg) => {
      const a = cfg.appearance;
      for (const card of gallery.children) {
        const id = card.dataset.theme;
        const on = a.matchSystem ? id === a.lightTheme || id === a.darkTheme : id === a.theme;
        card.setAttribute('aria-pressed', String(on));
        card.querySelector('.theme-slot').textContent = a.matchSystem && on
          ? (id === a.darkTheme && id === a.lightTheme ? 'Light and dark' : id === a.darkTheme ? 'In Dark Mode' : 'In Light Mode')
          : '';
      }
    });

    const current = app.theme;
    return [
      h('div', { class: 'section-intro' },
        h('p', {}, 'Point at a theme to try it on. Click to keep it.')),
      gallery,
      h('div', { class: 'button-row' },
        h('button', { class: 'btn', onclick: () => this.customize(current) },
          current.custom ? `Edit colors of ${current.name}` : `Make my own from ${current.name}`)),
      this.row('Follow light and dark mode', this.toggle('appearance.matchSystem', 'Follow light and dark mode'), {
        path: 'appearance.matchSystem',
        hint: 'Pick one light and one dark theme; NeoTerm switches with your Mac.',
      }),
      this.app.info.isMac ? this.row('Glowing window edge', this.toggle('appearance.glow', 'Glowing window edge'), {
        path: 'appearance.glow', hint: 'A rounded window with a neon edge. Applies to new windows.',
      }) : null,
      this.row('See-through window', this.slider('appearance.translucency', {
        min: 0, max: 60, step: 1, format: (v) => (v === 0 ? 'Off' : `${v}%`),
      }), { path: 'appearance.translucency', hint: 'Lets a blur of what is behind the window show through.' }),
      this.row('Space around text', this.slider('appearance.padding', {
        min: 0, max: 48, step: 1, format: (v) => `${v} px`,
      }), { path: 'appearance.padding' }),
      this.row('Dim panes you are not typing in', this.slider('appearance.dimInactivePanes', {
        min: 0, max: 60, step: 5, format: (v) => (v === 0 ? 'Off' : `${v}%`),
      }), { path: 'appearance.dimInactivePanes' }),
      this.row('Mark each command with its result', this.toggle('appearance.commandMarks', 'Mark each command with its result'), {
        path: 'appearance.commandMarks',
        hint: 'A small bar beside the prompt: green when the command worked, red when it failed. Needs shell integration.',
      }),
      this.row('Status bar', this.toggle('appearance.statusBar', 'Status bar'), { path: 'appearance.statusBar' }),
    ];
  }

  themeCard(theme) {
    const a = theme.ansi;
    const line = (...parts) => h('div', { class: 'tp-line' }, parts);
    const c = (color, text) => h('span', { style: { color } }, text);
    const card = h('button', {
      class: 'theme-card', 'aria-pressed': 'false', dataset: { theme: theme.id }, title: theme.name,
      onclick: () => this.chooseTheme(theme),
    },
    h('div', {
      class: 'theme-preview',
      style: { background: theme.background, color: theme.foreground, fontFamily: fontStack(this.app.config.text.fontFamily) },
    },
    line(c(a[4], '~/app'), ' ', c(a[3], '❯'), ' git status'),
    line(c(a[1], 'modified'), '  main.js'),
    line(c(a[2], 'new file'), '  theme.js'),
    line(c(a[4], '~/app'), ' ', c(a[3], '❯'), ' ', h('span', { class: 'tp-cursor', style: { background: theme.cursor } }))),
    h('div', { class: 'theme-meta' },
      h('span', { class: 'theme-name' }, theme.name),
      h('span', { class: 'theme-slot' })));
    card.addEventListener('mouseenter', () => {
      clearTimeout(this.previewTimer);
      this.previewTimer = setTimeout(() => this.app.previewTheme(theme), 90);
    });
    return card;
  }

  chooseTheme(theme) {
    clearTimeout(this.previewTimer);
    this.app.setTheme(theme.id);
  }

  /** Open the color editor, copying a built-in theme first. */
  customize(theme) {
    if (theme.custom) {
      this.editingTheme = theme.id;
      this.render();
      return;
    }
    const copy = {
      id: `custom-${Date.now().toString(36)}`,
      name: `My ${theme.name}`,
      dark: theme.dark,
      background: theme.background,
      foreground: theme.foreground,
      accent: theme.accent,
      cursor: theme.cursor,
      selection: theme.selection,
      ansi: [...theme.ansi],
    };
    this.editingTheme = copy.id;
    this.set('customThemes', [...this.app.config.customThemes, copy]);
    this.app.setTheme(copy.id);
  }

  themeEditor() {
    const { app } = this;
    const theme = findTheme(app.config, this.editingTheme);
    if (!theme.custom || theme.id !== this.editingTheme) {
      this.editingTheme = null;
      return this.appearance();
    }
    const save = (patch) => {
      const list = app.config.customThemes.map((t) => (t.id === theme.id ? { ...t, ...patch } : t));
      this.keepScroll = true;
      this.set('customThemes', list);
    };
    const well = (label, value, onPick) => {
      const input = h('input', { type: 'color', value, 'aria-label': label, oninput: () => onPick(input.value) });
      return h('label', { class: 'color-well', title: label }, input, h('span', {}, label));
    };
    const name = h('input', {
      class: 'text-input theme-name-input', type: 'text', value: theme.name, spellcheck: false, 'aria-label': 'Theme name',
      onchange: () => save({ name: name.value.trim() || 'Untitled theme' }),
      onkeydown: (event) => {
        if (event.key === 'Enter') name.blur();
      },
    });
    const ansiWell = (i) => {
      const input = h('input', {
        type: 'color', value: theme.ansi[i], 'aria-label': ANSI_NAMES[i],
        oninput: () => {
          const ansi = [...findTheme(app.config, theme.id).ansi];
          ansi[i] = input.value;
          save({ ansi });
        },
      });
      return h('label', { class: 'ansi-well', title: ANSI_NAMES[i] }, input);
    };
    return [
      h('button', {
        class: 'back-btn',
        onclick: () => {
          this.editingTheme = null;
          this.render();
        },
      }, icon('chevronLeft', 14), 'All themes'),
      this.row('Name', name, { stacked: true }),
      h('div', { class: 'well-grid' },
        well('Background', theme.background, (v) => save({ background: v })),
        well('Text', theme.foreground, (v) => save({ foreground: v })),
        well('Accent', theme.accent, (v) => save({ accent: v })),
        well('Cursor', theme.cursor, (v) => save({ cursor: v })),
        well('Selection', theme.selection, (v) => save({ selection: v }))),
      h('div', { class: 'field stacked' },
        h('div', { class: 'field-text' },
          h('div', { class: 'field-label' }, 'Terminal colors'),
          h('div', { class: 'field-hint' }, 'The 16 colors programs use. Top row is normal, bottom row is bright.')),
        h('div', { class: 'ansi-grid' }, Array.from({ length: 16 }, (_, i) => ansiWell(i)))),
      this.row('Use the dark window style', (() => {
        const input = h('input', {
          type: 'checkbox', role: 'switch', class: 'switch', checked: theme.dark, 'aria-label': 'Use the dark window style',
          onchange: () => save({ dark: input.checked }),
        });
        return input;
      })(), { hint: 'Turn off for themes with a light background.' }),
      h('div', { class: 'button-row' },
        h('button', {
          class: 'btn danger',
          onclick: async () => {
            const ok = await window.neo.confirm({
              message: `Delete the theme “${theme.name}”?`, confirmLabel: 'Delete Theme',
            });
            if (!ok) return;
            this.editingTheme = null;
            const a = app.config.appearance;
            for (const key of ['theme', 'lightTheme', 'darkTheme']) {
              if (a[key] === theme.id) await window.neo.config.reset(`appearance.${key}`);
            }
            this.set('customThemes', app.config.customThemes.filter((t) => t.id !== theme.id));
          },
        }, icon('trash', 14), 'Delete this theme')),
    ];
  }

  // ---- Text ------------------------------------------------------------------------

  text() {
    const fontSelect = h('select', {
      class: 'select', 'aria-label': 'Font',
      onchange: () => this.set('text.fontFamily', fontSelect.value),
    });
    const fill = (systemFonts) => {
      const current = this.app.config.text.fontFamily;
      const known = new Set([...BUNDLED_FONTS.map((f) => f.family), SYSTEM_MONO, ...systemFonts]);
      fontSelect.replaceChildren(
        h('optgroup', { label: 'Comes with NeoTerm' }, BUNDLED_FONTS.map((f) => h('option', { value: f.family }, f.family))),
        h('optgroup', { label: 'On this Mac' },
          h('option', { value: SYSTEM_MONO }, 'System monospace'),
          systemFonts.map((family) => h('option', { value: family }, family))),
        known.has(current) ? null : h('optgroup', { label: 'From your settings file' }, h('option', { value: current }, current)),
      );
      fontSelect.value = current;
    };
    fill([]);
    systemMonospaceFonts().then((fonts) => {
      if (fontSelect.isConnected) fill(fonts);
    });
    this.updaters.push((config) => {
      fontSelect.value = config.text.fontFamily;
    });

    return [
      this.row('Font', fontSelect, { path: 'text.fontFamily', stacked: true }),
      this.row('Size', this.slider('text.fontSize', { min: 8, max: 32, step: 0.5, format: (v) => `${v} px` }), { path: 'text.fontSize' }),
      this.row('Weight', this.select('text.fontWeight', [
        { value: 300, label: 'Light' }, { value: 400, label: 'Regular' }, { value: 500, label: 'Medium' }, { value: 600, label: 'Semibold' },
      ], { numeric: true }), { path: 'text.fontWeight' }),
      this.row('Bold weight', this.select('text.fontWeightBold', [
        { value: 500, label: 'Medium' }, { value: 600, label: 'Semibold' }, { value: 700, label: 'Bold' }, { value: 800, label: 'Extra bold' },
      ], { numeric: true }), { path: 'text.fontWeightBold' }),
      this.row('Line height', this.slider('text.lineHeight', { min: 1, max: 2, step: 0.05, format: (v) => v.toFixed(2) }), { path: 'text.lineHeight' }),
      this.row('Letter spacing', this.slider('text.letterSpacing', { min: -1, max: 4, step: 0.5, format: (v) => `${v} px` }), { path: 'text.letterSpacing' }),
      this.row('Cursor', this.segmented('text.cursorStyle', [
        { value: 'bar', label: 'Bar' }, { value: 'block', label: 'Block' }, { value: 'underline', label: 'Underline' },
      ]), { path: 'text.cursorStyle' }),
      this.row('Blinking cursor', this.toggle('text.cursorBlink', 'Blinking cursor'), { path: 'text.cursorBlink' }),
      this.row('Show bold text in bright colors', this.toggle('text.boldIsBright', 'Show bold text in bright colors'), { path: 'text.boldIsBright' }),
      this.row('Minimum contrast', this.slider('text.minimumContrast', {
        min: 1, max: 7, step: 0.5, format: (v) => (v === 1 ? 'Off' : `${v} : 1`),
      }), { path: 'text.minimumContrast', hint: 'Raise this if dim colors are hard to read. NeoTerm adjusts them just enough.' }),
    ];
  }

  // ---- Shell ------------------------------------------------------------------------

  shell() {
    const { info } = this.app;
    return [
      h('div', { class: 'section-intro' }, h('p', {}, 'These apply to tabs and panes you open from now on.')),
      this.row('Shell program', this.textField('shell.program', { placeholder: info.defaultShell, label: 'Shell program' }), {
        path: 'shell.program', stacked: true, hint: 'Leave empty to use your login shell.',
      }),
      this.row('Arguments', this.textField('shell.args', { placeholder: '-l', label: 'Shell arguments' }), {
        path: 'shell.args', stacked: true, hint: 'Leave empty to start a login shell.',
      }),
      this.row('Start folder', this.textField('shell.startIn', { placeholder: '~', label: 'Start folder' }), {
        path: 'shell.startIn', stacked: true,
      }),
      this.row('New tabs and panes open in', this.segmented('shell.newTabDirectory', [
        { value: 'current', label: 'Current folder' }, { value: 'home', label: 'Start folder' },
      ]), { path: 'shell.newTabDirectory', stacked: true }),
      this.row('Shell integration', this.toggle('shell.integration', 'Shell integration'), {
        path: 'shell.integration',
        hint: 'Lets zsh tell NeoTerm the current folder and when commands start and end. It powers folder names in tabs, command marks, timing and notifications. Your own zsh files load as usual.',
      }),
      this.row('NeoTerm prompt', this.toggle('shell.prompt', 'NeoTerm prompt'), {
        path: 'shell.prompt',
        hint: 'Shows the folder, git branch and an arrow that turns red after a failed command. Only replaces the stock zsh prompt; a prompt you set up yourself is left alone.',
      }),
    ];
  }

  // ---- Behavior --------------------------------------------------------------------

  behavior() {
    const mac = this.app.info.isMac;
    return [
      this.row('Lines of history to keep', this.numberField('behavior.scrollback', { min: 0, max: 1000000, step: 1000, label: 'Lines of history to keep' }), { path: 'behavior.scrollback' }),
      this.row('Copy text as soon as it is selected', this.toggle('behavior.copyOnSelect', 'Copy text as soon as it is selected'), { path: 'behavior.copyOnSelect' }),
      this.row('Right-click', this.segmented('behavior.rightClick', [
        { value: 'menu', label: 'Shows a menu' }, { value: 'paste', label: 'Pastes' },
      ]), { path: 'behavior.rightClick' }),
      mac ? this.row('Edit lines with ⌘', this.toggle('behavior.naturalEditing', 'Edit lines with Command'), {
        path: 'behavior.naturalEditing', hint: '⌘← and ⌘→ jump to the ends of the line, ⌘⌫ deletes back to the start.',
      }) : null,
      this.row('⇧↩ starts a new line', this.toggle('behavior.shiftEnterNewline', 'Shift Return starts a new line'), {
        path: 'behavior.shiftEnterNewline', hint: 'For multi-line input in tools like Claude Code.',
      }),
      mac ? this.row('Option key acts as Meta', this.toggle('behavior.optionIsMeta', 'Option key acts as Meta'), {
        path: 'behavior.optionIsMeta', hint: 'For Emacs-style shortcuts. Option then stops typing special characters.',
      }) : null,
      this.row('Bell', this.segmented('behavior.bell', [
        { value: 'visual', label: 'Flash' }, { value: 'sound', label: 'Sound' }, { value: 'none', label: 'Off' },
      ]), { path: 'behavior.bell' }),
      this.row('Ask before closing', this.segmented('behavior.confirmClose', [
        { value: 'running', label: 'If something is running' }, { value: 'always', label: 'Always' }, { value: 'never', label: 'Never' },
      ]), { path: 'behavior.confirmClose', stacked: true }),
      this.row('Notify when a long command finishes', this.toggle('behavior.notifyLongCommands', 'Notify when a long command finishes'), {
        path: 'behavior.notifyLongCommands', hint: 'Only when you are in another tab or app. Needs shell integration.',
      }),
      this.row('Counts as long after', h('div', { class: 'inline-unit' },
        this.numberField('behavior.longCommandSeconds', { min: 1, max: 3600, label: 'Seconds before a command counts as long' }), 'seconds'), {
        path: 'behavior.longCommandSeconds',
      }),
    ];
  }

  // ---- Shortcuts ---------------------------------------------------------------------

  keys() {
    const { app } = this;
    const mac = app.info.isMac;
    const usage = new Map(); // normalized shortcut → action labels
    for (const action of ACTIONS) {
      for (const key of keysFor(app.config, action.id)) {
        const norm = normalizeAccelerator(key, mac);
        usage.set(norm, [...(usage.get(norm) || []), action.label.replace(/…$/, '')]);
      }
    }
    const out = [
      h('div', { class: 'section-intro' },
        h('p', {}, 'Click a shortcut, then press the keys you want. Delete clears it, Escape cancels.')),
    ];
    for (const group of ['shell', 'edit', 'view', 'window', 'app']) {
      const actions = ACTIONS.filter((a) => a.menu === group && !a.hidden);
      if (!actions.length) continue;
      out.push(h('h3', { class: 'group-title' }, MENU_TITLES[group]));
      for (const action of actions) out.push(this.keyRow(action, usage));
    }
    return out;
  }

  keyRow(action, usage) {
    const { app } = this;
    const mac = app.info.isMac;
    const label = action.label.replace(/…$/, '');
    const keys = keysFor(app.config, action.id);
    const overridden = app.config.keybindings[action.id] !== undefined;
    const notes = [];
    for (const key of keys) {
      const norm = normalizeAccelerator(key, mac);
      const others = (usage.get(norm) || []).filter((l) => l !== label);
      if (others.length) notes.push(`${formatAccelerator(key, mac)} is also set for ${others.join(', ')}.`);
      if (RESERVED.has(norm)) notes.push(`${formatAccelerator(key, mac)} already belongs to macOS or the Edit menu.`);
    }
    const button = h('button', {
      class: 'key-btn', title: `Change the shortcut for ${label}`,
      onclick: () => this.startRecording(action, button),
    }, keys.length ? keys.map((key) => h('kbd', {}, formatAccelerator(key, mac))) : h('span', { class: 'key-none' }, 'Not set'));
    const reset = h('button', {
      class: 'reset-btn', title: 'Back to default', 'aria-label': `Reset shortcut for ${label}`, hidden: !overridden,
      onclick: () => {
        const next = { ...app.config.keybindings };
        delete next[action.id];
        this.keepScroll = true;
        this.set('keybindings', next);
      },
    }, icon('reset', 13));
    return h('div', { class: 'key-row' },
      h('div', { class: 'key-label' }, label, reset,
        notes.length ? h('div', { class: 'key-note' }, notes.join(' ')) : null),
      button);
  }

  startRecording(action, button) {
    this.stopRecording();
    const mac = this.app.info.isMac;
    button.classList.add('recording');
    button.replaceChildren('Press keys…');
    // While recording, key presses must reach this page, not the app menu.
    window.neo.window.setMenuShortcuts(false);
    const commit = (value) => {
      this.stopRecording();
      this.keepScroll = true;
      this.set('keybindings', { ...this.app.config.keybindings, [action.id]: value });
    };
    const onKey = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const bare = !event.metaKey && !event.ctrlKey && !event.altKey;
      if (event.key === 'Escape' && bare) {
        this.stopRecording();
        this.keepScroll = true;
        this.render();
        return;
      }
      if ((event.key === 'Backspace' || event.key === 'Delete') && bare) return commit('');
      const combo = acceleratorFromEvent(event);
      if (!combo) return; // only modifier keys so far
      const isFunctionKey = /(^|\+)F\d+$/.test(combo);
      if (bare && !isFunctionKey) {
        button.replaceChildren(`Add ${mac ? '⌘, ⌃ or ⌥' : 'Ctrl or Alt'}`);
        return;
      }
      commit(combo);
    };
    const onBlur = () => {
      this.stopRecording();
      this.keepScroll = true;
      this.render();
    };
    window.addEventListener('keydown', onKey, true);
    button.addEventListener('blur', onBlur, { once: true });
    this.recording = { onKey, button, onBlur };
  }

  stopRecording() {
    if (!this.recording) return;
    window.removeEventListener('keydown', this.recording.onKey, true);
    this.recording.button.removeEventListener('blur', this.recording.onBlur);
    this.recording.button.classList.remove('recording');
    this.recording = null;
    window.neo.window.setMenuShortcuts(true);
  }
}
