// Builds the app menu from the shared action list. The menu is what makes
// keyboard shortcuts work, so it is rebuilt whenever shortcuts change.

import { Menu } from 'electron';
import { ACTIONS, keysFor } from '../shared/defaults.js';

const MODIFIERS = new Set([
  'cmd', 'command', 'ctrl', 'control', 'cmdorctrl', 'commandorcontrol', 'alt', 'option', 'altgr', 'shift', 'super', 'meta',
]);
const NAMED_KEYS = new Set([
  'plus', 'space', 'tab', 'capslock', 'numlock', 'scrolllock', 'backspace', 'delete', 'insert', 'return', 'enter',
  'up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown', 'escape', 'esc', 'printscreen',
]);

/** Electron throws on a malformed shortcut, so check hand-edited ones first. */
export function isValidAccelerator(accelerator) {
  if (typeof accelerator !== 'string' || !accelerator.trim()) return false;
  const parts = accelerator.split('+').map((p) => p.trim());
  if (accelerator.endsWith('++')) parts.splice(-2, 2, 'plus');
  const keys = parts.filter((p) => !MODIFIERS.has(p.toLowerCase()));
  if (keys.length !== 1 || !keys[0]) return false;
  const key = keys[0].toLowerCase();
  return key.length === 1 || NAMED_KEYS.has(key) || /^f([1-9]|1[0-9]|2[0-4])$/.test(key) || /^num[0-9]$/.test(key);
}

/**
 * @param {{ config: object, run: (id: string) => void, isMac: boolean, isDev: boolean, appName: string }} options
 */
export function buildAppMenu({ config, run, isMac, isDev, appName }) {
  const itemsFor = (group) => {
    const items = [];
    for (const action of ACTIONS) {
      const menu = action.menu === 'app' && !isMac ? 'edit' : action.menu;
      if (menu !== group) continue;
      const keys = keysFor(config, action.id).filter(isValidAccelerator);
      if (action.sep && items.length) items.push({ type: 'separator' });
      const item = {
        id: action.id,
        label: action.label,
        accelerator: keys[0],
        visible: !action.hidden,
        acceleratorWorksWhenHidden: true,
        click: () => run(action.id),
      };
      if (action.id === 'view.statusBar') {
        item.type = 'checkbox';
        item.checked = Boolean(config.appearance.statusBar);
      }
      items.push(item);
      // Extra shortcuts for the same action ride on invisible items.
      keys.slice(1).forEach((key, i) => {
        items.push({
          id: `${action.id}#${i + 2}`,
          label: action.label,
          accelerator: key,
          visible: false,
          acceleratorWorksWhenHidden: true,
          click: () => run(action.id),
        });
      });
    }
    return items;
  };

  const template = [];
  if (isMac) {
    template.push({
      label: appName,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        ...itemsFor('app'),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }
  template.push({
    label: 'Shell',
    submenu: [...itemsFor('shell'), ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit' }])],
  });
  template.push({
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      ...itemsFor('edit'),
    ],
  });
  template.push({
    label: 'View',
    submenu: [
      ...itemsFor('view'),
      { type: 'separator' },
      { role: 'togglefullscreen' },
      ...(isDev
        ? [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]
        : []),
    ],
  });
  template.push({
    label: 'Window',
    role: 'window',
    submenu: [
      { role: 'minimize' },
      { role: 'zoom' },
      { type: 'separator' },
      ...itemsFor('window'),
      ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : []),
    ],
  });
  template.push({ label: 'Help', role: 'help', submenu: itemsFor('help') });

  return Menu.buildFromTemplate(template);
}
