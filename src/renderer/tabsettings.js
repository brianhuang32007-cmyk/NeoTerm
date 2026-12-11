// The panel a tab's code-window icon opens: the tab's name, the GitHub repo
// `git push` in that tab goes to, and context notes about what it's for.

import { h, icon } from './lib/util.js';

export class TabSettings {
  constructor(app) {
    this.app = app;
    this.el = null;
    this.tab = null;
  }

  get isOpen() {
    return Boolean(this.el);
  }

  open(tab, anchor) {
    this.close();
    this.tab = tab;
    const { app } = this;
    const current = tab.name || app.describe(tab.active).title;

    const name = h('input', {
      id: 'ts-name', type: 'text', value: current, spellcheck: false, autocomplete: 'off', placeholder: 'Tab name',
    });
    const repo = h('input', {
      id: 'ts-repo', type: 'text', value: tab.repo || '', spellcheck: false, autocomplete: 'off',
      placeholder: 'https://github.com/owner/repo', 'aria-describedby': 'ts-repo-hint',
    });
    const context = h('textarea', {
      id: 'ts-context', rows: 4, spellcheck: true,
      placeholder: 'What this tab is for: the task, notes, commands to remember',
    });
    context.value = tab.context || '';
    const error = h('div', { class: 'ts-error', role: 'alert', hidden: true });
    const done = h('button', { class: 'btn primary', type: 'submit' }, 'Done');

    const form = h('form', { class: 'ts-form', novalidate: true },
      h('div', { class: 'ts-head' },
        icon('codeWindow', 18),
        h('span', { class: 'ts-title', id: 'ts-title' }, 'Tab settings'),
        h('button', {
          class: 'icon-btn small', type: 'button', 'aria-label': 'Close', title: 'Close (esc)',
          onclick: () => this.close(),
        }, icon('x', 13))),
      h('div', { class: 'ts-field' },
        h('label', { for: 'ts-name' }, 'Tab name'),
        name),
      h('div', { class: 'ts-field' },
        h('label', { for: 'ts-repo' }, 'GitHub repository'),
        repo,
        h('div', { class: 'ts-hint', id: 'ts-repo-hint' },
          icon('push', 13),
          h('span', {}, h('code', {}, 'git push'), ' in this tab pushes here'))),
      h('div', { class: 'ts-field' },
        h('label', { for: 'ts-context' }, 'Context'),
        context),
      error,
      h('div', { class: 'ts-actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => this.close() }, 'Cancel'),
        done));

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      done.disabled = true;
      const ok = await this.save({ name: name.value, repo: repo.value, context: context.value }, error);
      done.disabled = false;
      if (ok) this.close();
      else repo.focus();
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.close();
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        form.requestSubmit();
      }
    });

    this.el = h('div', {
      class: 'tab-settings', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'ts-title',
    }, form);
    document.body.append(this.el);
    this.place(anchor);
    anchor?.classList.add('open');
    this.anchor = anchor;

    // Click elsewhere to close without saving, like Cancel.
    this.outside = (event) => {
      if (!this.el?.contains(event.target) && !anchor?.contains(event.target)) this.close();
    };
    setTimeout(() => window.addEventListener('pointerdown', this.outside, true));
    this.reposition = () => this.place(this.anchor);
    window.addEventListener('resize', this.reposition);

    name.focus();
    name.select();
  }

  /** Under the icon, kept inside the window. */
  place(anchor) {
    if (!this.el) return;
    const box = anchor?.getBoundingClientRect();
    const margin = 12;
    const width = this.el.offsetWidth;
    const app = document.querySelector('#app').getBoundingClientRect();
    let left = box ? box.left - 10 : app.left + 80;
    left = Math.max(app.left + margin, Math.min(left, app.right - width - margin));
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round((box ? box.bottom : app.top + 52) + 8)}px`;
  }

  async save({ name, repo, context }, error) {
    const { tab, app } = this;
    const wanted = repo.trim();
    let url = null;
    if (wanted || tab.repo) {
      const ids = app.workspace.sessionsIn(tab).map((s) => s.ptyId).filter((id) => id !== null);
      const result = await window.neo.pty.setRepo(ids, wanted);
      if (result?.error) {
        error.textContent = result.error;
        error.hidden = false;
        return false;
      }
      url = result?.url || null;
    }
    // An emptied name, or the automatic one left as it was, keeps the tab
    // titled after its folder or program.
    const newName = name.trim();
    const auto = app.describe(tab.active).title;
    if (!newName) tab.name = null;
    else if (tab.name || newName !== auto) tab.name = newName;
    tab.repo = url;
    // Panes opened in this tab later start with the same push target.
    for (const session of app.workspace.sessionsIn(tab)) session.repo = url;
    tab.context = context.trim();
    app.workspace.onChange();
    if (url) app.toast(`git push in this tab now goes to ${url.replace(/^https:\/\//, '')}`);
    return true;
  }

  close() {
    if (!this.el) return;
    window.removeEventListener('pointerdown', this.outside, true);
    window.removeEventListener('resize', this.reposition);
    this.anchor?.classList.remove('open');
    this.el.remove();
    this.el = null;
    this.tab = null;
    this.app.workspace.activeSession?.focus();
  }
}
