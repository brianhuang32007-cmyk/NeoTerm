// Command palette: type to find any command or theme, Return to run it.
// Themes preview on the whole app as you move through them.

import { ACTIONS, formatAccelerator, keysFor } from '../shared/defaults.js';
import { allThemes } from '../shared/themes.js';
import { fuzzyScore, h } from './lib/util.js';

export class Palette {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.mode = 'commands';
    this.results = [];
    this.selected = 0;

    this.input = h('input', {
      class: 'palette-input', type: 'text', spellcheck: false, autocomplete: 'off',
      'aria-label': 'Search commands', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list',
      oninput: () => this.filter(),
      onkeydown: (event) => this.keydown(event),
    });
    this.list = h('div', { class: 'palette-list', id: 'palette-list', role: 'listbox' });
    this.empty = h('div', { class: 'palette-empty', hidden: true });
    this.box = h('div', { class: 'palette-box', role: 'dialog', 'aria-label': 'Command palette' }, this.input, this.list, this.empty);
    el.append(this.box);
    el.addEventListener('mousedown', (event) => {
      if (event.target === el) this.close();
    });
    // Only follow the mouse when it actually moves, so the highlight doesn't
    // jump to whatever happens to sit under a resting pointer.
    this.list.addEventListener('mousemove', (event) => {
      const row = event.target.closest('.palette-item');
      if (row && Number(row.dataset.index) !== this.selected) this.select(Number(row.dataset.index), false);
    });
    this.list.addEventListener('click', (event) => {
      const row = event.target.closest('.palette-item');
      if (row) this.runItem(this.results[Number(row.dataset.index)]);
    });
  }

  get isOpen() {
    return !this.el.hidden;
  }

  open(mode = 'commands') {
    this.mode = mode;
    this.chosen = false;
    this.input.value = '';
    this.input.placeholder = mode === 'themes' ? 'Choose a theme' : 'Search commands and themes';
    this.el.hidden = false;
    this.items = this.buildItems();
    this.filter();
    if (mode === 'themes') {
      const current = this.results.findIndex((item) => item.theme?.id === this.app.theme.id);
      if (current >= 0) this.select(current);
    }
    this.input.focus();
  }

  close() {
    if (!this.isOpen) return;
    this.el.hidden = true;
    if (!this.chosen) this.app.previewTheme(null);
    this.app.workspace.activeSession?.focus();
  }

  buildItems() {
    const { app } = this;
    const themes = allThemes(app.config).map((theme) => ({
      label: this.mode === 'themes' ? theme.name : `Theme: ${theme.name}`,
      hint: theme.dark ? 'Dark' : 'Light',
      theme,
      run: () => app.setTheme(theme.id),
    }));
    if (this.mode === 'themes') return themes;
    const commands = ACTIONS.filter((action) => !action.hidden).map((action) => ({
      label: action.label.replace(/…$/, ''),
      hint: keysFor(app.config, action.id).map((key) => formatAccelerator(key, app.info.isMac))[0] || '',
      run: () => app.run(action.id),
    }));
    return [...commands, ...themes];
  }

  filter() {
    const query = this.input.value.trim();
    if (!query) {
      this.results = this.items;
    } else {
      this.results = this.items
        .map((item) => ({ item, score: fuzzyScore(query, item.label) }))
        .filter((r) => r.score >= 0)
        .sort((a, b) => b.score - a.score)
        .map((r) => r.item);
    }
    this.list.replaceChildren(...this.results.map((item, index) => h('div', {
      class: 'palette-item', role: 'option', id: `palette-item-${index}`, dataset: { index: String(index) },
    },
    item.theme ? h('span', { class: 'palette-swatch', style: { background: item.theme.background, borderColor: item.theme.accent } },
      h('span', { style: { background: item.theme.accent } })) : null,
    h('span', { class: 'palette-label' }, item.label),
    item.hint ? h('span', { class: 'palette-hint' }, item.hint) : null)));
    this.empty.hidden = this.results.length > 0;
    this.empty.textContent = `Nothing matches “${query}”. Try a shorter search.`;
    this.select(0);
  }

  select(index, scroll = true) {
    if (!this.results.length) {
      this.selected = -1;
      this.app.previewTheme(null);
      return;
    }
    this.selected = (index + this.results.length) % this.results.length;
    [...this.list.children].forEach((row, i) => {
      row.classList.toggle('selected', i === this.selected);
      row.setAttribute('aria-selected', String(i === this.selected));
    });
    const row = this.list.children[this.selected];
    if (scroll) row?.scrollIntoView({ block: 'nearest' });
    this.input.setAttribute('aria-activedescendant', row?.id || '');
    const item = this.results[this.selected];
    // Only preview once the user has shown interest in themes.
    const interested = this.mode === 'themes' || this.input.value.trim().length > 0;
    this.app.previewTheme(item.theme && interested ? item.theme : null);
  }

  keydown(event) {
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) {
      event.preventDefault();
      this.select(this.selected + 1);
    } else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) {
      event.preventDefault();
      this.select(this.selected - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.runItem(this.results[this.selected]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }

  runItem(item) {
    if (!item) return;
    this.chosen = Boolean(item.theme);
    this.el.hidden = true;
    if (!item.theme) this.app.previewTheme(null);
    this.app.workspace.activeSession?.focus();
    item.run();
  }
}
