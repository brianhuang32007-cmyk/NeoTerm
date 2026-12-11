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

// Tab motion: other tabs slide aside as one is dragged past them, and a
// dropped tab settles into its slot. Off for people who ask for less motion.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const SLIDE = { duration: 190, easing: 'cubic-bezier(0.22, 0.9, 0.32, 1)' };
const SETTLE = { duration: 220, easing: 'cubic-bezier(0.18, 0.95, 0.3, 1.04)' };

/** Where an element's layout puts it, ignoring any translate on it. */
function layoutLeft(el) {
  const shift = parseFloat(getComputedStyle(el).translate) || 0;
  return el.getBoundingClientRect().left - shift;
}

/**
 * Slide from where `el` was on screen (`from`, a viewport x) to where the
 * layout now puts it, picking up from any slide already under way.
 */
function slideFrom(el, from) {
  const dx = from - layoutLeft(el);
  for (const animation of el.getAnimations()) animation.cancel();
  if (reduceMotion.matches || Math.abs(dx) < 0.5) return;
  el.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], SLIDE);
}

export class TabStrip {
  constructor(app, workspace, el) {
    this.app = app;
    this.workspace = workspace;
    this.el = el;
    this.items = new Map(); // tab.id → { el, parts }
    this.renaming = null;
    this.shownActive = null;

    // More tabs than fit: the row scrolls sideways. A mouse wheel scrolls it
    // too (trackpads already scroll sideways), and faded ends show there is more.
    el.addEventListener('wheel', (event) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY;
    }, { passive: false });
    el.addEventListener('scroll', () => this.updateEdges(), { passive: true });
    new ResizeObserver(() => {
      this.updateEdges();
      this.revealActive();
    }).observe(el);
  }

  /** Fade whichever ends of the row have tabs scrolled out of sight. */
  updateEdges() {
    const { scrollLeft, scrollWidth, clientWidth } = this.el;
    this.el.classList.toggle('more-left', scrollLeft > 1);
    this.el.classList.toggle('more-right', scrollLeft + clientWidth < scrollWidth - 1);
  }

  /** Scroll the open tab into view if it's partly hidden. */
  revealActive() {
    const item = this.workspace.activeTab && this.items.get(this.workspace.activeTab.id);
    if (!item || this.el.classList.contains('reordering')) return;
    const row = this.el.getBoundingClientRect();
    const tab = item.el.getBoundingClientRect();
    const pad = 28; // room for the open tab's flared foot and the faded end
    if (tab.left < row.left + pad) this.el.scrollLeft -= row.left + pad - tab.left;
    else if (tab.right > row.right - pad) this.el.scrollLeft += tab.right - (row.right - pad);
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
    this.updateEdges();
    if (activeTab !== this.shownActive) {
      this.shownActive = activeTab;
      this.revealActive();
    }
  }

  create(tab) {
    const parts = {
      // The code-window icon opens this tab's settings. The tab's status dot
      // sits on its corner.
      settings: h('button', {
        class: 'tab-icon', title: 'Tab settings', 'aria-label': 'Tab settings', 'aria-haspopup': 'dialog', tabIndex: -1,
        onclick: (event) => {
          event.stopPropagation();
          this.workspace.activateTab(tab);
          this.app.openTabSettings(tab, event.currentTarget);
        },
        onpointerdown: (event) => event.stopPropagation(),
        ondblclick: (event) => event.stopPropagation(),
      }, icon('codeWindow', 16)),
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
      parts.settings, parts.color, parts.title, parts.detail, parts.key, parts.close);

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
    parts.settings.append(parts.state);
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
    el.title = [
      tab.name, info.tooltip, paneCount > 1 ? `${paneCount} panes` : '',
      tab.repo ? `git push → ${tab.repo}` : '', tab.context,
    ].filter(Boolean).join('\n');
    parts.settings.classList.toggle('has-repo', Boolean(tab.repo));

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
    parts.state.dataset.state = state;

    parts.key.textContent = index < 9 ? `${this.app.info.isMac ? '⌘' : 'Ctrl+'}${index + 1}` : '';
  }

  // ---- drag to reorder ----------------------------------------------------------

  pointerDown(event, tab, el) {
    if (event.button !== 0 || this.renaming === tab.id) return;
    if (event.target.closest('.tab-close, .tab-icon')) return;
    this.workspace.activateTab(tab);
    const startX = event.clientX;
    const startY = event.clientY;
    const box0 = el.getBoundingClientRect();
    // Where in the tab it was grabbed, so the tab stays under the cursor.
    const grab = startX - box0.left;
    const grabY = startY - box0.top;
    let dragging = false;
    let lastX = startX;
    let lastY = startY;
    let scrollTimer = null;
    // 'row': sliding along the tab row. 'lifted': pulled out of the row,
    // floating as a small window (a new window if let go). 'away': dragged
    // past the window's edge: now a real window following the cursor.
    let mode = 'row';
    let ghost = null;

    // Lay the tab where the cursor is, measured from where the row would put
    // it, and clamped to the row.
    const place = () => {
      el.style.translate = '';
      const natural = el.getBoundingClientRect();
      const row = this.el.getBoundingClientRect();
      const left = Math.min(Math.max(lastX - grab, row.left), row.right - natural.width);
      el.style.translate = `${left - natural.left}px 0`;
    };

    // Swap with a neighbour once the dragged tab's middle passes the middle of
    // that neighbour's slot (its slot, not where its slide has got to, so a
    // swap can't undo itself mid-slide).
    const reorder = () => {
      const tabs = this.workspace.tabs;
      const from = tabs.indexOf(tab);
      const box = el.getBoundingClientRect();
      const middle = box.left + box.width / 2;
      const slotMiddle = (t) => {
        const other = t && this.items.get(t.id)?.el;
        return other ? layoutLeft(other) + other.offsetWidth / 2 : null;
      };
      const before = slotMiddle(tabs[from - 1]);
      const after = slotMiddle(tabs[from + 1]);
      let to = from;
      if (before !== null && middle < before) to = from - 1;
      else if (after !== null && middle > after) to = from + 1;
      if (to === from) return;
      this.withSlides(el, () => {
        this.workspace.moveTab(tab, to);
        this.render(); // reorder the row now, not next frame, so place() measures the new spot
      });
      place();
    };

    // Near either end of a row that scrolls, keep scrolling while held there.
    const autoScroll = () => {
      clearInterval(scrollTimer);
      scrollTimer = null;
      if (mode !== 'row') return;
      const row = this.el.getBoundingClientRect();
      const edge = 36;
      const dir = lastX < row.left + edge ? -1 : lastX > row.right - edge ? 1 : 0;
      if (!dir || this.el.scrollWidth <= this.el.clientWidth) return;
      scrollTimer = setInterval(() => {
        const before = this.el.scrollLeft;
        this.el.scrollLeft += dir * 12;
        if (this.el.scrollLeft === before) return;
        place();
        reorder();
      }, 16);
    };

    // ---- pulling a tab out into its own window ----

    const frame = () => document.querySelector('#app').getBoundingClientRect();
    const outOfRow = () => {
      const row = this.el.getBoundingClientRect();
      return lastY < row.top - 28 || lastY > row.bottom + 34;
    };
    // Anywhere over the tab bar counts, not just the row of tabs (which
    // shrinks while one is pulled out).
    const backInRow = () => {
      const bar = document.querySelector('#titlebar').getBoundingClientRect();
      return lastY >= bar.top - 6 && lastY <= bar.bottom + 14 && lastX >= bar.left && lastX <= bar.right;
    };
    const outOfWindow = () => {
      const f = frame();
      return lastX < f.left || lastX > f.right || lastY < f.top || lastY > f.bottom;
    };
    const moveGhost = () => {
      if (ghost) ghost.style.translate = `${Math.round(lastX - grab)}px ${Math.round(lastY - grabY)}px`;
    };

    const lift = () => {
      mode = 'lifted';
      clearInterval(scrollTimer);
      const box = el.getBoundingClientRect();
      ghost = this.makeGhost(el, box.width);
      moveGhost();
      document.body.append(ghost);
      // Its slot closes up: the tab leaves the row and its neighbours slide in.
      this.withSlides(el, () => {
        el.style.display = 'none';
      });
      document.documentElement.classList.add('tearing-tab');
    };

    const lowerBack = () => {
      mode = 'row';
      const from = ghost.querySelector('.tab').getBoundingClientRect();
      ghost.remove();
      ghost = null;
      document.documentElement.classList.remove('tearing-tab');
      this.withSlides(el, () => {
        el.style.display = '';
      });
      place();
      // Drop from where the floating tab was into the row.
      const at = el.getBoundingClientRect();
      if (!reduceMotion.matches) {
        el.animate([{ transform: `translateY(${from.top - at.top}px)` }, { transform: 'none' }], SLIDE);
      }
    };

    // Hand the tab to a new window under the cursor. Its preview fades as
    // the window fades in over the same spot.
    const tearOff = () => {
      mode = 'away';
      const row = this.el.getBoundingClientRect();
      const padLeft = parseFloat(getComputedStyle(this.el).paddingLeft) || 0;
      const where = { x: row.left + padLeft + grab, y: box0.top + grabY }; // the tab's spot in the new window
      const fading = ghost;
      ghost = null;
      document.documentElement.classList.remove('tearing-tab');
      if (fading) {
        const out = fading.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduceMotion.matches ? 0 : 200, easing: 'ease-out', fill: 'forwards' });
        out.finished.then(() => fading.remove(), () => fading.remove());
      }
      const payload = this.workspace.detachTab(tab);
      return window.neo.tearOff.start(payload, where);
    };

    const move = (ev) => {
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (!dragging) {
        if (Math.hypot(lastX - startX, lastY - startY) < 5) return;
        dragging = true;
        el.neoDrag = (el.neoDrag || 0) + 1; // a settle still landing from a last drag must not undo this one
        for (const animation of el.getAnimations()) animation.finish();
        el.classList.add('dragging');
        this.el.classList.add('reordering');
        document.documentElement.classList.add('dragging-tab');
      }
      const canTear = this.workspace.tabs.length > 1;
      if (mode === 'row') {
        if (canTear && (outOfRow() || outOfWindow())) lift();
        else {
          place();
          reorder();
          autoScroll();
          return;
        }
      }
      if (mode === 'lifted') {
        if (backInRow()) {
          lowerBack();
          reorder();
          return;
        }
        moveGhost();
        if (outOfWindow()) tearing = tearOff();
        return;
      }
      if (mode === 'away') window.neo.tearOff.move();
    };
    let tearing = null;

    const stop = async () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', stop, true);
      window.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('blur', stop);
      clearInterval(scrollTimer);
      if (!dragging) return;
      document.documentElement.classList.remove('dragging-tab');
      this.el.classList.remove('reordering');
      if (mode === 'lifted') tearing = tearOff(); // let go outside the row: a new window right here
      if (mode === 'away') {
        await tearing;
        window.neo.tearOff.end();
        return;
      }
      // Settle into the slot from wherever it was let go. It stays lifted
      // (solid, above the others) until it lands.
      const from = el.getBoundingClientRect().left;
      el.style.translate = '';
      slideFrom(el, from);
      const drag = el.neoDrag;
      const land = () => {
        if (el.neoDrag !== drag) return; // picked up again before it landed
        el.classList.remove('dragging');
      };
      const settling = el.getAnimations().find((animation) => !(animation instanceof CSSTransition));
      if (settling) {
        settling.effect.updateTiming(SETTLE);
        settling.finished.then(land, land);
      } else {
        land();
      }
      this.workspace.activeSession?.focus();
    };
    // On the window, not the tab: reordering moves the tab within the row,
    // which would drop a pointer capture taken on it.
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', stop, true);
    window.addEventListener('pointercancel', stop, true);
    window.addEventListener('blur', stop);
  }

  /** Run a change to the row, sliding every other tab from where it was to where it ends up. */
  withSlides(except, change) {
    const others = [...this.items.values()].map((item) => item.el).filter((e) => e !== except && e.isConnected);
    const was = new Map(others.map((e) => [e, e.getBoundingClientRect().left]));
    change();
    for (const e of others) if (e.isConnected) slideFrom(e, was.get(e));
  }

  /**
   * The floating preview of a tab pulled out of the row: the tab itself on
   * top of a small window, which is what letting go will make.
   */
  makeGhost(el, width) {
    const tab = el.cloneNode(true);
    tab.classList.add('active', 'dragging');
    tab.style.translate = '';
    tab.style.width = `${width}px`;
    tab.removeAttribute('title');
    const app = document.querySelector('#app').getBoundingClientRect();
    const w = Math.round(Math.max(width + 60, Math.min(420, app.width * 0.36)));
    const lines = [0.72, 0.46, 0.6].map((f) => h('span', { style: { width: `${Math.round(f * 100)}%` } }));
    return h('div', { class: 'tear-ghost', 'aria-hidden': 'true' },
      tab,
      h('div', { class: 'tear-window', style: { width: `${w}px`, height: `${Math.round(w * 0.58)}px` } }, lines));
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
      { id: 'settings', label: 'Tab Settings…' },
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
    if (choice === 'settings') {
      this.workspace.activateTab(tab);
      this.app.openTabSettings(tab, this.items.get(tab.id)?.parts.settings);
    } else if (choice === 'rename') this.rename(tab);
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
