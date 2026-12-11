// The only bridge between the page and the system. The page gets a small,
// fixed set of functions and never touches Node or Electron directly.

const { contextBridge, ipcRenderer, webUtils } = require('electron');

/** One listener per channel; returns a function that removes it. */
function on(channel, callback) {
  const handler = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('neo', {
  info: () => ipcRenderer.invoke('app:info'),

  config: {
    get: () => ipcRenderer.invoke('config:get'),
    set: (path, value) => ipcRenderer.invoke('config:set', path, value),
    reset: (path) => ipcRenderer.invoke('config:reset', path),
    onChange: (callback) => on('config:changed', callback),
    onError: (callback) => on('config:error', callback),
  },

  // Dragging a tab out of the window into a new one.
  tearOff: {
    start: (payload, grab) => ipcRenderer.invoke('tab:tear-off', payload, grab),
    move: () => ipcRenderer.send('tab:tear-off-move'),
    end: () => ipcRenderer.send('tab:tear-off-end'),
  },
  ask: {
    start: (options) => ipcRenderer.send('ask:start', options),
    stop: (id) => ipcRenderer.send('ask:stop', id),
    onEvent: (callback) => on('ask:event', callback),
  },
  pty: {
    create: (options) => ipcRenderer.invoke('pty:create', options),
    write: (id, data) => ipcRenderer.send('pty:write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', id, cols, rows),
    ack: (id, count) => ipcRenderer.send('pty:ack', id, count),
    kill: (id) => ipcRenderer.send('pty:kill', id),
    cwd: (id) => ipcRenderer.invoke('pty:cwd', id),
    process: (id) => ipcRenderer.invoke('pty:process', id),
    setRepo: (ids, repo) => ipcRenderer.invoke('tab:set-repo', ids, repo),
    adopt: (id) => ipcRenderer.invoke('pty:adopt', id),
    onData: (callback) => on('pty:data', callback),
    onExit: (callback) => on('pty:exit', callback),
    onProcess: (callback) => on('pty:process', callback),
  },

  window: {
    create: (options) => ipcRenderer.send('window:new', options),
    close: (options) => ipcRenderer.send('window:close', options),
    setMenuShortcuts: (enabled) => ipcRenderer.send('window:menu-shortcuts', Boolean(enabled)),
    resizeStart: (edge) => ipcRenderer.send('window:resize-start', String(edge)),
    resizeMove: () => ipcRenderer.send('window:resize-move'),
    resizeEnd: () => ipcRenderer.send('window:resize-end'),
    onState: (callback) => on('window:state', callback),
  },

  onAction: (callback) => on('app:action', callback),
  onFocusTab: (callback) => on('app:focus-tab', callback),
  run: (actionId) => ipcRenderer.send('app:run', actionId),

  confirm: (options) => ipcRenderer.invoke('dialog:confirm', options),
  popupMenu: (items) => ipcRenderer.invoke('menu:popup', items),
  notify: (options) => ipcRenderer.send('notify', options),
  beep: () => ipcRenderer.send('app:beep'),
  openExternal: (url) => ipcRenderer.send('shell:open-external', url),
  gitBranch: (dir) => ipcRenderer.invoke('git:branch', dir),

  clipboard: {
    read: () => ipcRenderer.invoke('clipboard:read'),
    write: (text) => ipcRenderer.send('clipboard:write', text),
  },

  /** Full path of a file dropped onto the window. */
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
});
