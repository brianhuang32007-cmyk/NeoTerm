// The strip under the terminals: folder, git branch, what's running and how
// the last command went, then pane size, shell and theme on the right.

import { formatDuration, frameThrottle, h, icon, prettyPath } from './lib/util.js';

export class StatusBar {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.branch = { cwd: null, name: null, at: 0 };
    this.ticker = null;

    this.folderText = h('span', { class: 'sb-text' });
    this.folder = h('button', {
      class: 'sb-item sb-button sb-folder', title: 'Copy folder path',
      onclick: () => {
        const cwd = this.app.workspace.activeSession?.cwd;
        if (!cwd) return;
        window.neo.clipboard.write(cwd);
        this.app.toast('Folder path copied');
        this.app.workspace.activeSession?.focus();
      },
    }, icon('folder', 13), this.folderText);
    this.branchText = h('span', { class: 'sb-text' });
    this.branchEl = h('span', { class: 'sb-item sb-branch', hidden: true, title: 'Git branch' }, icon('branch', 13), this.branchText);
    this.commandEl = h('span', { class: 'sb-item sb-command', hidden: true });

    this.broadcastEl = h('button', {
      class: 'sb-item sb-button sb-flag', hidden: true, title: 'Stop typing in all panes',
      onclick: () => this.app.run('pane.broadcast'),
    }, icon('broadcast', 13), 'Typing in all panes');
    this.zoomEl = h('button', {
      class: 'sb-item sb-button sb-flag', hidden: true, title: 'Show all panes again',
      onclick: () => this.app.run('pane.zoom'),
    }, icon('zoom', 13), 'Pane zoomed');
    this.sizeEl = h('span', { class: 'sb-item sb-size', title: 'Columns × rows' });
    this.shellEl = h('span', { class: 'sb-item', title: 'Shell' });
    this.themeEl = h('button', {
      class: 'sb-item sb-button', title: 'Change theme',
      onclick: () => this.app.run('theme.pick'),
    });

    el.append(
      h('div', { class: 'sb-group' }, this.folder, this.branchEl, this.commandEl),
      h('div', { class: 'sb-group sb-right' }, this.broadcastEl, this.zoomEl, this.sizeEl, this.shellEl, this.themeEl),
    );
    this.update = frameThrottle(() => this.render());
  }

  render() {
    const { app } = this;
    const visible = app.config.appearance.statusBar;
    this.el.hidden = !visible;
    clearInterval(this.ticker);
    this.ticker = null;
    if (!visible) return;

    const tab = app.workspace.activeTab;
    const session = tab?.active;
    if (!session) return;

    const path = prettyPath(session.cwd, app.info.home);
    this.folderText.textContent = path || 'No folder';
    this.folder.title = session.cwd ? `${session.cwd}\nClick to copy` : 'Folder unknown';

    this.refreshBranch(session.cwd);
    this.branchEl.hidden = !this.branch.name || this.branch.cwd !== session.cwd;
    this.branchText.textContent = this.branch.name || '';

    this.renderCommand(session);
    if (session.running) this.ticker = setInterval(() => this.renderCommand(session), 1000);

    this.broadcastEl.hidden = !tab.broadcast;
    this.zoomEl.hidden = !tab.zoomed;
    const { cols, rows } = session.size;
    this.sizeEl.textContent = cols ? `${cols} × ${rows}` : '';
    this.shellEl.textContent = session.shellName || '';
    this.themeEl.textContent = app.theme.name;
  }

  renderCommand(session) {
    const el = this.commandEl;
    if (session.running) {
      const elapsed = Date.now() - session.running.startedAt;
      const name = session.running.command || session.process || 'Command';
      el.hidden = elapsed < 1000;
      el.dataset.state = 'running';
      el.textContent = `${truncate(name, 48)} running for ${formatDuration(elapsed)}`;
      el.title = session.running.command || '';
    } else if (session.lastExit) {
      const { code, duration, command } = session.lastExit;
      el.hidden = false;
      el.dataset.state = code === 0 ? 'ok' : 'fail';
      el.textContent = code === 0
        ? `Finished in ${formatDuration(duration)}`
        : `Exit code ${code} after ${formatDuration(duration)}`;
      el.title = command || '';
    } else {
      el.hidden = true;
    }
  }

  /** Look the branch up again when the folder changes or a command ends. */
  async refreshBranch(cwd, force = false) {
    if (!cwd) return;
    const fresh = this.branch.cwd === cwd && Date.now() - this.branch.at < 4000;
    if (fresh && !force) return;
    this.branch.at = Date.now();
    const previous = this.branch.cwd === cwd ? this.branch.name : null;
    this.branch.cwd = cwd;
    this.branch.name = previous;
    const name = await window.neo.gitBranch(cwd);
    if (this.branch.cwd !== cwd) return;
    if (name !== this.branch.name) {
      this.branch.name = name;
      this.update();
    }
  }
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
