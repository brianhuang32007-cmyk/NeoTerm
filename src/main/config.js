// Reads, writes and watches the settings file. The file only holds what the
// user changed; everything else comes from DEFAULT_CONFIG.

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CONFIG, diffFromDefaults, sanitizeConfig, setPath } from '../shared/defaults.js';

export function configDirectory() {
  if (process.env.NEOTERM_CONFIG_DIR) return process.env.NEOTERM_CONFIG_DIR;
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'neoterm');
}

export class ConfigStore extends EventEmitter {
  constructor(dir = configDirectory()) {
    super();
    this.dir = dir;
    this.file = path.join(dir, 'config.json');
    this.config = sanitizeConfig({});
    this.lastWritten = null;
    this.saveTimer = null;
    this.watcher = null;
    this.error = null;
  }

  /** Load from disk. A broken file keeps the settings already in memory. */
  load() {
    let text;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') this.error = `Can't read ${this.file}: ${err.message}`;
      return this.config;
    }
    if (text === this.lastWritten) return this.config;
    try {
      this.config = sanitizeConfig(text.trim() ? JSON.parse(text) : {});
      this.error = null;
    } catch (err) {
      this.error = `config.json isn't valid JSON, so your last working settings are still in use. ${err.message}`;
    }
    return this.config;
  }

  get() {
    return this.config;
  }

  set(keyPath, value) {
    this.config = sanitizeConfig(setPath(this.config, keyPath, value));
    this.changed();
  }

  /** Put one setting, or everything, back to its default. */
  reset(keyPath) {
    if (!keyPath) {
      this.config = sanitizeConfig({});
    } else {
      const fallback = keyPath.split('.').reduce((o, k) => (o == null ? undefined : o[k]), DEFAULT_CONFIG);
      this.config = sanitizeConfig(setPath(this.config, keyPath, structuredClone(fallback)));
    }
    this.changed();
  }

  changed() {
    this.error = null;
    this.emit('change', this.config);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 250);
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const text = `${JSON.stringify(diffFromDefaults(this.config), null, 2)}\n`;
    if (text === this.lastWritten) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, this.file);
      this.lastWritten = text;
    } catch (err) {
      this.error = `Can't save settings to ${this.file}: ${err.message}`;
      this.emit('error', this.error);
    }
  }

  /** Make sure the file exists so "Open settings file" has something to open. */
  ensureFile() {
    if (!fs.existsSync(this.file)) {
      this.lastWritten = null;
      this.save();
    }
    return this.file;
  }

  /** Pick up edits made to the file by hand while the app is running. */
  watch() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      let timer = null;
      this.watcher = fs.watch(this.dir, (_event, name) => {
        if (name && name !== 'config.json') return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (this.saveTimer) return; // our own pending write wins
          const before = JSON.stringify(this.config);
          const hadError = this.error;
          this.load();
          if (this.error && this.error !== hadError) this.emit('error', this.error);
          if (JSON.stringify(this.config) !== before) this.emit('change', this.config);
        }, 120);
      });
    } catch {
      // Watching is a convenience; the app works without it.
    }
  }

  close() {
    this.watcher?.close();
    if (this.saveTimer) this.save();
  }
}
