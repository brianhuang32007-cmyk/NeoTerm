// Tabs and split panes. Each tab holds a tree: a leaf is one terminal, a
// branch splits its space between two children, side by side or stacked.

import { TerminalSession } from './session.js';
import { clamp, h } from './lib/util.js';

let nextTabId = 1;

const leaf = (session) => ({ session });

function leaves(node, out = []) {
  if (node.session) out.push(node.session);
  else {
    leaves(node.a, out);
    leaves(node.b, out);
  }
  return out;
}

/** Replace the leaf holding `session` using `fn(leafNode)`; returns the new tree. */
function mapLeaf(node, session, fn) {
  if (node.session) return node.session === session ? fn(node) : node;
  return { ...node, a: mapLeaf(node.a, session, fn), b: mapLeaf(node.b, session, fn) };
}

/** Remove a leaf; its sibling takes over the freed space. */
function removeLeaf(node, session) {
  if (node.session) return node.session === session ? null : node;
  const a = removeLeaf(node.a, session);
  const b = removeLeaf(node.b, session);
  if (!a) return b;
  if (!b) return a;
  return { ...node, a, b };
}

export class Workspace {
  constructor(app, rootEl) {
    this.app = app;
    this.rootEl = rootEl;
    this.tabs = [];
    this.activeTab = null;
    this.onChange = () => {};
  }

  get activeSession() {
    return this.activeTab?.active || null;
  }

  allSessions() {
    return this.tabs.flatMap((tab) => leaves(tab.root));
  }

  sessionsIn(tab) {
    return leaves(tab.root);
  }

  tabOf(session) {
    return this.tabs.find((tab) => leaves(tab.root).includes(session)) || null;
  }

  // ---- tabs ------------------------------------------------------------------

  async directoryForNew() {
    if (this.app.config.shell.newTabDirectory !== 'current') return null;
    const current = this.activeSession;
    return current ? current.currentCwd() : null;
  }

  async newTab({ cwd } = {}) {
    const startIn = cwd === undefined ? await this.directoryForNew() : cwd;
    const session = new TerminalSession(this.app, { cwd: startIn });
    const tab = {
      id: `t${nextTabId++}`,
      name: null,
      color: null,
      repo: null, // tab settings: where `git push` in this tab goes
      context: '', // tab settings: notes on what this tab is for
      root: leaf(session),
      active: session,
      zoomed: null,
      broadcast: false,
      unseen: false,
      attention: null, // 'done' | 'failed' once a background command finishes
      el: h('div', { class: 'tabview', role: 'tabpanel' }),
    };
    const at = this.activeTab ? this.tabs.indexOf(this.activeTab) + 1 : this.tabs.length;
    this.tabs.splice(at, 0, tab);
    this.rootEl.append(tab.el);
    this.renderTab(tab);
    this.activateTab(tab);
    await session.start();
    if (this.activeTab === tab) session.focus();
    return tab;
  }

  activateTab(tab) {
    if (!tab || !this.tabs.includes(tab)) return;
    this.activeTab = tab;
    tab.unseen = false;
    tab.attention = null;
    for (const t of this.tabs) t.el.classList.toggle('active', t === tab);
    this.syncVisibility();
    tab.active?.focus();
    this.onChange();
  }

  activateIndex(index) {
    const tab = index === 8 ? this.tabs[this.tabs.length - 1] : this.tabs[index];
    if (tab) this.activateTab(tab);
  }

  cycleTab(delta) {
    if (this.tabs.length < 2) return;
    const i = this.tabs.indexOf(this.activeTab);
    this.activateTab(this.tabs[(i + delta + this.tabs.length) % this.tabs.length]);
  }

  moveTab(tab, toIndex) {
    const from = this.tabs.indexOf(tab);
    const to = clamp(toIndex, 0, this.tabs.length - 1);
    if (from === -1 || from === to) return;
    this.tabs.splice(from, 1);
    this.tabs.splice(to, 0, tab);
    this.onChange();
  }

  async closeTab(tab = this.activeTab, { confirm = true } = {}) {
    if (!tab) return;
    const sessions = leaves(tab.root);
    if (confirm && !(await this.confirmClose(sessions, 'tab'))) return;
    this.removeTab(tab);
  }

  async closeOtherTabs(keep) {
    const others = this.tabs.filter((t) => t !== keep);
    if (!(await this.confirmClose(others.flatMap((t) => leaves(t.root)), 'tabs'))) return;
    for (const tab of others) this.removeTab(tab);
  }

  /**
   * Take a tab out of this window to move it to a new one: its panes are
   * snapshotted and let go without stopping their shells. Returns what the
   * new window needs to rebuild it.
   */
  detachTab(tab) {
    const snapshot = (node) => (node.session
      ? { pane: node.session.snapshot(), active: node.session === tab.active }
      : { dir: node.dir, ratio: node.ratio, a: snapshot(node.a), b: snapshot(node.b) });
    const payload = {
      name: tab.name, color: tab.color, repo: tab.repo, context: tab.context,
      tree: snapshot(tab.root),
    };
    const index = this.tabs.indexOf(tab);
    for (const session of leaves(tab.root)) session.release();
    tab.el.remove();
    this.tabs.splice(index, 1);
    if (this.activeTab === tab) this.activateTab(this.tabs[Math.min(index, this.tabs.length - 1)]);
    else this.onChange();
    return payload;
  }

  /** Rebuild a tab another window let go of (see detachTab), shells and all. */
  async adoptTab(payload) {
    let active = null;
    const build = (node) => {
      if (node.pane) {
        const session = new TerminalSession(this.app, { cwd: node.pane.cwd, repo: payload.repo, adopt: node.pane });
        if (node.active) active = session;
        return leaf(session);
      }
      return { dir: node.dir, ratio: node.ratio, a: build(node.a), b: build(node.b) };
    };
    const root = build(payload.tree);
    const sessions = leaves(root);
    const tab = {
      id: `t${nextTabId++}`,
      name: payload.name ?? null,
      color: payload.color ?? null,
      repo: payload.repo ?? null,
      context: payload.context ?? '',
      root,
      active: active || sessions[0],
      zoomed: null,
      broadcast: false,
      unseen: false,
      attention: null,
      el: h('div', { class: 'tabview', role: 'tabpanel' }),
    };
    this.tabs.push(tab);
    this.rootEl.append(tab.el);
    this.renderTab(tab);
    this.activateTab(tab);
    await Promise.all(sessions.map((session) => session.start()));
    tab.active.focus();
    this.onChange();
    return tab;
  }

  removeTab(tab) {
    const index = this.tabs.indexOf(tab);
    if (index === -1) return;
    for (const session of leaves(tab.root)) session.dispose();
    tab.el.remove();
    this.tabs.splice(index, 1);
    if (!this.tabs.length) {
      this.activeTab = null;
      window.neo.window.close({ confirmed: true });
      return;
    }
    if (this.activeTab === tab) this.activateTab(this.tabs[Math.min(index, this.tabs.length - 1)]);
    else this.onChange();
  }

  /** Ask before closing terminals that still have something running. */
  async confirmClose(sessions, what) {
    const mode = this.app.config.behavior.confirmClose;
    if (mode === 'never') return true;
    const busy = sessions.filter((s) => s.busy);
    if (mode === 'running' && !busy.length) return true;
    const noun = { pane: 'this pane', tab: 'this tab', tabs: 'the other tabs' }[what];
    const names = [...new Set(busy.map((s) => s.busyLabel))];
    const running = names.length === 1 ? `${names[0]} is running` : `${names.length} programs are running`;
    return window.neo.confirm({
      message: busy.length ? `Close ${noun} while ${running}?` : `Close ${noun}?`,
      detail: busy.length ? 'Closing stops whatever is running there.' : undefined,
      confirmLabel: what === 'pane' ? 'Close Pane' : what === 'tab' ? 'Close Tab' : 'Close Tabs',
    });
  }

  // ---- panes -------------------------------------------------------------------

  /** Split the focused pane. dir is 'row' (side by side) or 'col' (stacked). */
  async split(dir) {
    const tab = this.activeTab;
    if (!tab) return;
    const current = tab.active;
    const cwd = await this.directoryForNew();
    const session = new TerminalSession(this.app, { cwd, repo: tab.repo });
    tab.zoomed = null;
    tab.root = mapLeaf(tab.root, current, (node) => ({ dir, ratio: 0.5, a: node, b: leaf(session) }));
    tab.active = session;
    this.renderTab(tab);
    this.syncVisibility();
    await session.start();
    if (this.activeTab === tab && tab.active === session) session.focus();
    this.onChange();
  }

  async closePane(session = this.activeSession, { confirm = true } = {}) {
    if (!session) return;
    const tab = this.tabOf(session);
    if (!tab) return;
    if (confirm && !(await this.confirmClose([session], 'pane'))) return;
    const remaining = removeLeaf(tab.root, session);
    if (!remaining) {
      this.removeTab(tab);
      return;
    }
    session.dispose();
    tab.root = remaining;
    if (tab.zoomed === session) tab.zoomed = null;
    if (tab.active === session) tab.active = leaves(remaining)[0];
    this.renderTab(tab);
    this.syncVisibility();
    if (this.activeTab === tab) tab.active.focus();
    this.onChange();
  }

  /** Called when a terminal gets keyboard focus. */
  paneFocused(session) {
    const tab = this.tabOf(session);
    if (!tab) return;
    if (tab.active !== session) {
      tab.active = session;
      this.markFocused(tab);
      this.onChange();
    }
  }

  focusPane(session) {
    const tab = this.tabOf(session);
    if (!tab) return;
    tab.active = session;
    if (tab.zoomed && tab.zoomed !== session) {
      tab.zoomed = session;
      this.renderTab(tab);
      this.syncVisibility();
    }
    this.markFocused(tab);
    session.focus();
    this.onChange();
  }

  focusDirection(direction) {
    const tab = this.activeTab;
    if (!tab || tab.zoomed) return;
    const current = tab.active.el.getBoundingClientRect();
    let best = null;
    let bestDistance = Infinity;
    for (const session of leaves(tab.root)) {
      if (session === tab.active) continue;
      const r = session.el.getBoundingClientRect();
      const overlapsY = r.top < current.bottom - 1 && r.bottom > current.top + 1;
      const overlapsX = r.left < current.right - 1 && r.right > current.left + 1;
      let distance = Infinity;
      if (direction === 'left' && overlapsY && r.right <= current.left + 2) distance = current.left - r.right;
      if (direction === 'right' && overlapsY && r.left >= current.right - 2) distance = r.left - current.right;
      if (direction === 'up' && overlapsX && r.bottom <= current.top + 2) distance = current.top - r.bottom;
      if (direction === 'down' && overlapsX && r.top >= current.bottom - 2) distance = r.top - current.bottom;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = session;
      }
    }
    if (best) this.focusPane(best);
  }

  cyclePane(delta) {
    const tab = this.activeTab;
    if (!tab) return;
    const all = leaves(tab.root);
    if (all.length < 2) return;
    this.focusPane(all[(all.indexOf(tab.active) + delta + all.length) % all.length]);
  }

  toggleZoom() {
    const tab = this.activeTab;
    if (!tab || leaves(tab.root).length < 2) return;
    tab.zoomed = tab.zoomed ? null : tab.active;
    this.renderTab(tab);
    this.syncVisibility();
    tab.active.focus();
    this.onChange();
  }

  toggleBroadcast() {
    const tab = this.activeTab;
    if (!tab) return;
    tab.broadcast = !tab.broadcast;
    tab.el.classList.toggle('broadcast', tab.broadcast);
    this.onChange();
  }

  /** Mirror typing into the tab's other panes when broadcasting is on. */
  userInput(session, data) {
    const tab = this.tabOf(session);
    if (!tab?.broadcast || tab.active !== session) return;
    for (const other of leaves(tab.root)) {
      if (other !== session && other.ptyId !== null && !other.exited) window.neo.pty.write(other.ptyId, data);
    }
  }

  // ---- layout ----------------------------------------------------------------------

  renderTab(tab) {
    const count = leaves(tab.root).length;
    tab.el.replaceChildren(tab.zoomed ? tab.zoomed.el : this.buildNode(tab.root));
    tab.el.classList.toggle('multi', count > 1 && !tab.zoomed);
    tab.el.classList.toggle('zoomed', Boolean(tab.zoomed));
    this.markFocused(tab);
  }

  buildNode(node) {
    if (node.session) return node.session.el;
    const first = h('div', { class: 'slot', style: { flexGrow: String(node.ratio) } }, this.buildNode(node.a));
    const second = h('div', { class: 'slot', style: { flexGrow: String(1 - node.ratio) } }, this.buildNode(node.b));
    const divider = h('div', {
      class: 'divider',
      role: 'separator',
      'aria-orientation': node.dir === 'row' ? 'vertical' : 'horizontal',
      title: 'Drag to resize. Double-click to even out.',
    });
    const split = h('div', { class: `split ${node.dir}` }, first, divider, second);

    const setRatio = (ratio) => {
      node.ratio = clamp(ratio, 0.1, 0.9);
      first.style.flexGrow = String(node.ratio);
      second.style.flexGrow = String(1 - node.ratio);
    };
    divider.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      divider.setPointerCapture(event.pointerId);
      document.documentElement.classList.add(node.dir === 'row' ? 'resizing-x' : 'resizing-y');
      const box = split.getBoundingClientRect();
      const move = (ev) => {
        setRatio(node.dir === 'row' ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height);
      };
      const stop = () => {
        divider.removeEventListener('pointermove', move);
        divider.removeEventListener('pointerup', stop);
        divider.removeEventListener('pointercancel', stop);
        document.documentElement.classList.remove('resizing-x', 'resizing-y');
        this.activeSession?.focus();
      };
      divider.addEventListener('pointermove', move);
      divider.addEventListener('pointerup', stop);
      divider.addEventListener('pointercancel', stop);
    });
    divider.addEventListener('dblclick', () => setRatio(0.5));
    return split;
  }

  markFocused(tab) {
    for (const session of leaves(tab.root)) session.el.classList.toggle('focused', session === tab.active);
  }

  /** Tell each terminal whether it is on screen right now. */
  syncVisibility() {
    for (const tab of this.tabs) {
      const shown = tab === this.activeTab;
      for (const session of leaves(tab.root)) {
        session.setVisible(shown && (!tab.zoomed || tab.zoomed === session));
      }
    }
  }
}
