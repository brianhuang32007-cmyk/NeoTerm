// Find in the focused terminal's output. Floats at the top right of the pane.

import { h, icon } from './lib/util.js';

export class FindBar {
  constructor(app) {
    this.app = app;
    this.session = null;
    this.options = { caseSensitive: false, regex: false };

    this.input = h('input', {
      class: 'find-input', type: 'text', placeholder: 'Find in output', spellcheck: false, 'aria-label': 'Find in output',
      oninput: () => this.search({ incremental: true }),
      onkeydown: (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          this.search({ backwards: event.shiftKey });
        } else if (event.key === 'Escape') {
          event.preventDefault();
          this.close();
        }
      },
    });
    this.count = h('span', { class: 'find-count', 'aria-live': 'polite' });
    this.caseBtn = this.toggle('Aa', 'Match case', 'caseSensitive');
    this.regexBtn = this.toggle('.*', 'Regular expression', 'regex');
    this.el = h('div', { class: 'findbar', role: 'search', hidden: true },
      this.input,
      this.count,
      this.caseBtn,
      this.regexBtn,
      h('button', { class: 'icon-btn small', title: 'Previous match (⇧↩)', 'aria-label': 'Previous match', onclick: () => this.search({ backwards: true }) }, icon('chevronUp', 14)),
      h('button', { class: 'icon-btn small', title: 'Next match (↩)', 'aria-label': 'Next match', onclick: () => this.search() }, icon('chevronDown', 14)),
      h('button', { class: 'icon-btn small', title: 'Close (esc)', 'aria-label': 'Close find', onclick: () => this.close() }, icon('x', 14)),
    );
    this.el.addEventListener('mousedown', (event) => {
      if (event.target !== this.input) event.preventDefault(); // keep typing focus in the field
    });
  }

  toggle(label, title, key) {
    const button = h('button', {
      class: 'find-toggle', title, 'aria-label': title, 'aria-pressed': 'false',
      onclick: () => {
        this.options[key] = !this.options[key];
        button.setAttribute('aria-pressed', String(this.options[key]));
        this.search({ incremental: true });
      },
    }, label);
    return button;
  }

  get isOpen() {
    return !this.el.hidden;
  }

  open(session) {
    if (!session?.term) return;
    if (this.session && this.session !== session) this.detach();
    this.session = session;
    session.overlayEl.append(this.el);
    session.onFindResults = (state) => this.showCount(state);
    this.el.hidden = false;
    const selection = session.term.getSelection();
    if (selection && !selection.includes('\n')) this.input.value = selection;
    this.input.focus();
    this.input.select();
    if (this.input.value) this.search({ incremental: true });
    else this.showCount({ index: -1, count: 0 });
  }

  search({ backwards = false, incremental = false } = {}) {
    if (!this.session) return;
    const query = this.input.value;
    if (!query) {
      this.session.clearFind();
      return;
    }
    const found = this.session.find(query, { backwards, incremental, ...this.options });
    if (!found) this.showCount({ index: -1, count: 0 });
  }

  showCount({ index, count }) {
    const query = this.input.value;
    this.el.classList.toggle('no-results', Boolean(query) && count === 0);
    if (!query) this.count.textContent = '';
    else if (count === 0) this.count.textContent = 'No matches';
    else this.count.textContent = index >= 0 ? `${index + 1} of ${count}` : `${count} found`;
  }

  detach() {
    if (!this.session) return;
    this.session.clearFind();
    this.session.onFindResults = null;
    this.session = null;
  }

  close() {
    const session = this.session;
    this.detach();
    this.el.hidden = true;
    this.el.remove();
    session?.focus();
  }
}
