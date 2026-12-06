// Runs after `npm install`.
//
// node-pty ships a small prebuilt helper program that starts each shell. npm
// unpacks it without the executable bit, and without that bit every terminal
// fails with "posix_spawnp failed". This puts the bit back.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const prebuilds = path.join(root, 'node_modules', 'node-pty', 'prebuilds');

let fixed = 0;
if (fs.existsSync(prebuilds)) {
  for (const dir of fs.readdirSync(prebuilds)) {
    const helper = path.join(prebuilds, dir, 'spawn-helper');
    if (fs.existsSync(helper)) {
      fs.chmodSync(helper, 0o755);
      fixed += 1;
    }
  }
}
if (fixed) console.log(`neoterm: made ${fixed} node-pty helper(s) executable`);
