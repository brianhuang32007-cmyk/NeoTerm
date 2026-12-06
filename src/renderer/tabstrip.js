// The row of tabs in the title bar: titles, state dots, drag to reorder,
// double-click to rename, right-click for more.

import { h, icon } from './lib/util.js';

const TAB_COLORS = [
  { label: 'Red', ansi: 1 },
  { label: 'Yellow', ansi: 3 },
  { label: 'Green', ansi: 2 },
  { label: 'Cyan', ansi: 6 },
  { label: 'Blue', ansi: 4 },
  { label: 'Magenta', ansi: 5 },
];

export class TabStrip {
  constructor(app, workspace, el) {
    this.app = app;
    this.workspace = workspace;
    this.el = el;
    this.items = new Map(); // tab.id → { el, parts }
    this.renaming = null;
  }

  render() {
    const { tabs, activeTab } = this.workspace;
    const seen = new Set();
    tabs.forEach((tab, index) => {
      seen.add(tab.id);
      let item = this.items.get(tab.id);
      if (!item) {
        item = this.create(tab);
        this.items.set(tab.id, item);
      }
      this.update(tab, item, index, tab === activeTab);
      if (this.el.children[index] !== item.el) this.el.insertBefore(item.el, this.el.children[index] || null);
    });
    for (const [id, item] of this.items) {
      if (!seen.has(id)) {
        item.el.remove();
        this.items.delete(id);
      }
    }
  }

  create(tab) {
    const parts = {
      glyph: h('span', { class: 'tab-glyph', 'aria-hidden': 'true' }, '>_'),
      color: h('span', { class: 'tab-color', hidden: true }),
      state: h('span', { class: 'tab-state', hidden: true }),
      title: h('span', { class: 'tab-title' }),
      detail: h('span', { class: 'tab-detail' }),
      key: h('span', { class: 'tab-key', 'aria-hidden': 'true' }),
      close: h('button', {
        class: 'tab-close', title: 'Close tab', 'aria-label': 'Close tab', tabIndex: -1,
        onclick: (event) => {
          event.stopPropagation();
          this.workspace.closeTab(tab);
        },
        onpointerdown: (event) => event.stopPropagation(),
      }, icon('x', 12)),
    };
    const el = h('div', { class: 'tab', role: 'tab', dataset: { tab: tab.id } },
      parts.glyph, parts.color, parts.state, parts.title, parts.detail, parts.key, parts.close);

    el.addEventListener('pointerdown', (event) => this.pointerDown(event, tab, el));
    el.addEventListener('auxclick', (event) => {
      if (event.button === 1) this.workspace.closeTab(tab);
    });
    el.addEventListener('dblclick', (event) => {
      if (!event.target.closest('.tab-close')) this.rename(tab);
    });
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      this.menu(tab);
    });
    return { el, parts };
  }

  update(tab, item, index, active) {
    const { el, parts } = item;
    const info = this.app.describe(tab.active);
    const paneCount = this.workspace.sessionsIn(tab).length;
    el.classList.toggle('active', active);
    el.setAttribute('aria-selected', String(active));

    if (this.renaming !== tab.id) {
      parts.title.textContent = tab.name || info.title;
      parts.detail.textContent = tab.name ? '' : info.detail;
    }
    parts.detail.hidden = !parts.detail.textContent;
    el.title = [tab.name, info.tooltip, paneCount > 1 ? `${paneCount} panes` : ''].filter(Boolean).join('\n');

    parts.color.hidden = tab.color === null;
    if (tab.color !== null) parts.color.style.background = `var(--ansi-${tab.color})`;

    // One dot, most important reason first.
    let state = '';
    if (tab.attention === 'failed') state = 'failed';
    else if (tab.attention === 'done') state = 'done';
    else if (info.state === 'running') state = 'running';
    else if (tab.unseen && !active) state = 'unseen';
    else if (info.state === 'failed' && !active) state = 'failed';
    parts.state.hidden = !state;
    parts.glyph.hidden = Boolean(state); // the state dot takes the glyph's place
    parts.state.dataset.state = state;

    parts.key.textContent = index < 9 ? `${this.app.info.isMac ? '⌘' : 'Ctrl+'}${index + 1}` : '';
  }

  // ---- drag to reorder ----------------------------------------------------------

  pointerDown(event, tab, el) {
    if (event.button !== 0 || this.renaming === tab.id) return;
    this.workspace.activateTab(tab);
    const startX = event.clientX;
    let dragging = false;

    const move = (ev) => {
      if (!dragging && Math.abs(ev.clientX - startX) < 6) return;
      if (!dragging) {
        dragging = true;
        el.classList.add('dragging');
        el.setPointerCapture(event.pointerId);
      }
      const tabs = this.workspace.tabs;
      const from = tabs.indexOf(tab);
      // Swap with a neighbour once the pointer passes its midpoint.
      const before = tabs[from - 1] && this.items.get(tabs[from - 1].id)?.el.getBoundingClientRect();
      const after = tabs[from + 1] && this.items.get(tabs[from + 1].id)?.el.getBoundingClientRect();
      if (before && ev.clientX < before.left + before.width / 2) this.workspace.moveTab(tab, from - 1);
      else if (after && ev.clientX > after.left + after.width / 2) this.workspace.moveTab(tab, from + 1);
    };
    const stop = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', stop);
      el.removeEventListener('pointercancel', stop);
      el.classList.remove('dragging');
      if (dragging) this.workspace.activeSession?.focus();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  }

  // ---- rename ---------------------------------------------------------------------

  rename(tab) {
    const item = this.items.get(tab.id);
    if (!item || this.renaming) return;
    this.renaming = tab.id;
    const current = tab.name || this.app.describe(tab.active).title;
    const input = h('input', {
      class: 'tab-rename', type: 'text', value: current, spellcheck: false,
      'aria-label': 'Tab name', placeholder: 'Tab name',
    });
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      this.renaming = null;
      if (save) tab.name = input.value.trim() || null;
      input.replaceWith(item.parts.title);
      this.render();
      this.workspace.activeSession?.focus();
    };
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') finish(true);
      if (event.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('pointerdown', (event) => event.stopPropagation());
    input.addEventListener('dblclick', (event) => event.stopPropagation());
    item.parts.title.replaceWith(input);
    item.parts.detail.hidden = true;
    input.focus();
    input.select();
  }

  // ---- right-click menu ----------------------------------------------------------------

  async menu(tab) {
    const choice = await window.neo.popupMenu([
      { id: 'rename', label: 'Rename Tab…' },
      {
        label: 'Tab Color',
        submenu: [
          { id: 'color:none', label: 'None', type: 'checkbox', checked: tab.color === null },
          { type: 'separator' },
          ...TAB_COLORS.map((c) => ({
            id: `color:${c.ansi}`, label: c.label, type: 'checkbox', checked: tab.color === c.ansi,
          })),
        ],
      },
      { type: 'separator' },
      { id: 'new', label: 'New Tab' },
      { id: 'splitRight', label: 'Split Right' },
      { id: 'splitDown', label: 'Split Down' },
      { type: 'separator' },
      { id: 'close', label: 'Close Tab' },
      { id: 'closeOthers', label: 'Close Other Tabs', enabled: this.workspace.tabs.length > 1 },
    ]);
    if (!choice) return;
    if (choice === 'rename') this.rename(tab);
    else if (choice.startsWith('color:')) {
      tab.color = choice === 'color:none' ? null : Number(choice.slice(6));
      this.render();
    } else if (choice === 'new') this.workspace.newTab();
    else if (choice === 'splitRight' || choice === 'splitDown') {
      this.workspace.activateTab(tab);
      this.workspace.split(choice === 'splitRight' ? 'row' : 'col');
    } else if (choice === 'close') this.workspace.closeTab(tab);
    else if (choice === 'closeOthers') this.workspace.closeOtherTabs(tab);
  }
}
