// End-to-end check: starts the real app in a hidden window, drives it the way
// a person would (new tabs, splits, commands, settings) and reports what
// passed. Uses a throwaway home folder and settings file, so nothing of yours
// is read or changed and nothing lands in your shell history.
//
//   npm test                       run the checks
//   NEOTERM_SHOTS=/some/dir npm test   also save screenshots there
//   NEOTERM_TEST_SHOW=1 npm test       watch it happen in a visible window

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neoterm-test-'));
const home = path.join(tmp, 'home');
const configDir = path.join(tmp, 'config');
const shots = process.env.NEOTERM_SHOTS || null;
fs.mkdirSync(path.join(home, 'project', '.git'), { recursive: true });
fs.writeFileSync(path.join(home, 'project', '.git', 'HEAD'), 'ref: refs/heads/feature/tabs\n');
fs.writeFileSync(path.join(home, '.zshrc'), '');
fs.mkdirSync(configDir, { recursive: true });
fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify({
  // No shell program, so the default (your login shell, via $SHELL) is what
  // gets tested; SHELL is pinned to zsh in the launch environment below.
  shell: { startIn: home, env: { HOME: home } },
  appearance: { statusBar: true }, // off by default, but several checks read it
}));
if (shots) fs.mkdirSync(shots, { recursive: true });

const results = [];
const problems = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail && !ok ? `\n        ${detail}` : ''}`);
};

const app = await electron.launch({
  args: [root],
  cwd: root,
  env: {
    ...process.env, SHELL: '/bin/zsh', NEOTERM_TEST: '1',
    NEOTERM_CLAUDE_BIN: path.join(root, 'scripts/fixtures/fake-claude.mjs'),
    NEOTERM_FAKE_CLAUDE_LOG: path.join(tmp, 'claude-calls.jsonl'), NEOTERM_CONFIG_DIR: configDir, NEOTERM_USER_DATA: path.join(tmp, 'userdata') },
});
const page = await app.firstWindow();
page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') problems.push(`console: ${message.text()}`);
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shot = async (name) => {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
};
const run = (id, arg) => page.evaluate(([i, a]) => window.__neo.app.run(i, a), [id, arg]);
const type = (text) => page.evaluate((t) => window.__neo.app.workspace.activeSession.send(t), text);
const screen = () => page.evaluate(() => {
  const term = window.__neo.app.workspace.activeSession.term;
  const buffer = term.buffer.active;
  const lines = [];
  for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '');
  return lines.join('\n').replace(/\n+$/, '');
});
const state = () => page.evaluate(() => {
  const { app } = window.__neo;
  const ws = app.workspace;
  const s = ws.activeSession;
  return {
    tabs: ws.tabs.length,
    panes: ws.activeTab ? ws.sessionsIn(ws.activeTab).length : 0,
    cwd: s?.cwd,
    integration: s?.hasIntegration,
    lastExit: s?.lastExit,
    running: Boolean(s?.running),
    process: s?.process,
    cols: s?.term?.cols,
    rows: s?.term?.rows,
    webgl: Boolean(s?.webgl),
    fontSize: s?.term?.options.fontSize,
    theme: app.theme.id,
    bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
    marks: s ? [...s.marks.values()].map((m) => m.state) : [],
    title: document.title,
    tabTitles: [...document.querySelectorAll('.tab .tab-title')].map((el) => el.textContent),
    status: document.querySelector('#statusbar')?.innerText.replace(/\s+/g, ' ').trim(),
  };
});
const waitFor = async (what, fn, timeout = 8000) => {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    await sleep(80);
  }
  throw new Error(`timed out waiting for ${what}`);
};
const waitForScreen = (pattern) => waitFor(`"${pattern}" on screen`, async () => pattern.test(await screen()));

try {
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  check('window loads', true);

  await waitForScreen(/[%$#] ?$/m);
  let s = await state();
  check('shell starts and shows a prompt', true);
  check('terminal has a sensible size', s.cols >= 40 && s.rows >= 10, `${s.cols}x${s.rows}`);
  check('shell integration reports the folder', s.integration && s.cwd === home, `cwd=${s.cwd} integration=${s.integration}`);
  // NeoTerm's prompt reads like the stock one (user@host ~ %), but colors
  // @host in the theme's magenta, so check the color of the @.
  const atColor = await page.evaluate(() => {
    const buffer = window.__neo.app.workspace.activeSession.term.buffer.active;
    for (let y = buffer.length - 1; y >= 0; y--) {
      const line = buffer.getLine(y);
      const x = line?.translateToString(true).indexOf('@') ?? -1;
      if (x >= 0) {
        const cell = line.getCell(x);
        return cell.isFgPalette() ? cell.getFgColor() : -1;
      }
    }
    return null;
  });
  check('NeoTerm prompt replaces the stock prompt', atColor === 5, `@ color ${atColor}: ${await screen()}`);
  await shot('01-first-launch');

  // Every row must fit inside the pane, or the bottom line is cut off.
  const fits = await page.evaluate(() => {
    const pane = document.querySelector('.pane.focused .xterm').getBoundingClientRect();
    const rows = document.querySelector('.pane.focused .xterm-screen').getBoundingClientRect();
    return { ok: rows.bottom <= pane.bottom + 0.5, rows: rows.bottom, pane: pane.bottom };
  });
  check('the last row fits inside the window', fits.ok, JSON.stringify(fits));

  // A glow window resizes from handles on its glowing edge. Simulated mouse
  // events don't move the real cursor, which is what the main process reads,
  // so a stand-in cursor is moved along with them.
  if (await page.evaluate(() => document.documentElement.classList.contains('glow'))) {
    const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
    await app.evaluate(({ screen }) => {
      globalThis.neoTestCursor = { x: 0, y: 0 };
      screen.getCursorScreenPoint = () => ({ ...globalThis.neoTestCursor });
    });
    const setCursor = (x, y) => app.evaluate((_e, p) => { globalThis.neoTestCursor = p; }, { x, y });
    const before = await bounds();
    const box = await page.locator('.rz-se').boundingBox();
    const [cx, cy] = [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
    await setCursor(before.x + cx, before.y + cy);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await setCursor(before.x + cx + 60, before.y + cy + 40);
    await page.mouse.move(cx + 1, cy + 1);
    await page.mouse.up();
    await sleep(150);
    const after = await bounds();
    check('dragging the glowing corner resizes the window',
      after.width === before.width + 60 && after.height === before.height + 40 && after.x === before.x,
      `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
    check('the window has its close, minimize and zoom buttons',
      await app.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows()[0];
        return w.isResizable() && w.isClosable() && w.isMinimizable() && w.isFullScreenable();
      }));
  }

  await type('echo neo-$((6*7))\r');
  await waitForScreen(/^neo-42$/m);
  check('commands run and print output', true);
  s = await waitFor('exit status', async () => {
    const now = await state();
    return now.lastExit ? now : null;
  });
  check('successful command is recorded', s.lastExit.code === 0 && s.marks.includes('ok'), JSON.stringify(s.lastExit));

  await type('false\r');
  s = await waitFor('failed exit status', async () => {
    const now = await state();
    return now.lastExit?.code === 1 ? now : null;
  });
  check('failed command is recorded with its exit code', s.marks.includes('fail'), JSON.stringify(s.marks));
  check('status bar shows the failure', /Exit code 1/.test(s.status), s.status);

  await type('cd project\r');
  s = await waitFor('folder change', async () => {
    const now = await state();
    return now.cwd?.endsWith('/project') ? now : null;
  });
  check('tab title follows the folder', s.tabTitles[0] === 'project', JSON.stringify(s.tabTitles));
  s = await waitFor('git branch', async () => {
    const now = await state();
    return /feature\/tabs/.test(now.status) ? now : null;
  });
  check('status bar shows the git branch', true);
  check('prompt shows the git branch', /project feature\/tabs %/.test(await screen()), (await screen()).split('\n').slice(-2).join(' | '));

  // Colors, so the screenshot shows the palette.
  await type('for i in 1 2 3 4 5 6; do printf "\\e[3${i}m color $i \\e[0m"; done; echo; printf "\\e[1mbold\\e[0m \\e[3mitalic\\e[0m \\e[4munderline\\e[0m https://example.com\\n"\r');
  await waitForScreen(/color 6/);
  await sleep(300);
  await shot('02-commands');

  await type('sleep 30\r');
  s = await waitFor('running command', async () => {
    const now = await state();
    return now.running && now.process === 'sleep' ? now : null;
  }, 6000);
  check('a running program is detected', s.tabTitles[0] === 'sleep', JSON.stringify(s.tabTitles));
  await type('\x03');
  await waitFor('interrupt', async () => !(await state()).running);
  check('Control-C stops it', true);

  await run('pane.splitRight');
  await waitFor('second pane', async () => (await state()).panes === 2);
  await waitForScreen(/% ?$/m);
  s = await state();
  check('split right opens a second pane in the same folder', s.cwd?.endsWith('/project'), s.cwd);
  await run('pane.splitDown');
  await waitFor('third pane', async () => (await state()).panes === 3);
  await waitForScreen(/% ?$/m);
  await type('echo bottom-right\r');
  await waitForScreen(/^bottom-right$/m);
  await run('pane.focusLeft');
  s = await state();
  check('focus moves between panes', /neo-42/.test(await screen()));
  await sleep(250);
  await shot('03-split-panes');

  await run('pane.zoom');
  check('zoom shows one pane', await page.evaluate(() => document.querySelectorAll('.tabview.active .pane').length === 1));
  await run('pane.zoom');
  check('zoom restores all panes', await page.evaluate(() => document.querySelectorAll('.tabview.active .pane').length === 3));

  await run('tab.new');
  await waitFor('second tab', async () => (await state()).tabs === 2);

  // Tab settings: the code-window icon opens them; a repo set there becomes
  // where a plain `git push` in that tab goes, and not in other tabs.
  {
    await page.locator('.tab').nth(0).locator('.tab-icon').click();
    await page.waitForSelector('.tab-settings');
    check('the tab icon opens tab settings, centred over the app', await page.evaluate(() => {
      const app = document.querySelector('#app').getBoundingClientRect();
      const p = document.querySelector('.tab-settings').getBoundingClientRect();
      const centred = Math.abs((p.left + p.right) / 2 - (app.left + app.right) / 2) < 2
        && Math.abs((p.top + p.bottom) / 2 - (app.top + app.bottom) / 2) < 2;
      return centred && document.activeElement?.id === 'ts-name';
    }));
    await page.fill('#ts-repo', 'nope; rm -rf ~');
    await page.click('.tab-settings .btn.primary');
    await sleep(150);
    check('tab settings refuse a link that isn\'t a repo', await page.evaluate(() => !document.querySelector('.ts-error').hidden));
    await page.fill('#ts-repo', 'github.com/octo/demo');
    await page.fill('#ts-context', 'demo notes');
    await page.click('.tab-settings .btn.primary');
    await waitFor('panel closes', async () => page.evaluate(() => !document.querySelector('.tab-settings')));
    // The tab redraws on the next frame; wait for its tooltip to catch up.
    const read = () => page.evaluate(() => {
      const t = window.__neo.app.workspace.tabs[0];
      return { repo: t.repo, context: t.context, tooltip: document.querySelector('.tab').title };
    });
    const saved = await waitFor('tab tooltip', async () => {
      const now = await read();
      return now.tooltip.includes('git push →') ? now : null;
    }, 3000).catch(read);
    check('tab settings save the repo and context', saved.repo === 'https://github.com/octo/demo' && saved.context === 'demo notes'
      && saved.tooltip.includes('git push → https://github.com/octo/demo'), JSON.stringify(saved));
    await page.evaluate(() => window.__neo.app.run('tab.select1'));
    await type('clear; echo "push=$(git config --get remote.pushDefault)@$(git config --get remote.neoterm.url)"\r');
    await waitForScreen(/^push=neoterm@https:\/\/github.com\/octo\/demo$/m);
    check('git push in that tab goes to its repo', true);
    await page.evaluate(() => window.__neo.app.run('tab.select2'));
    await type('clear; echo "push=$(git config --get remote.pushDefault)."\r');
    await waitForScreen(/^push=\.$/m);
    check('other tabs keep their usual git push', true);
    // Clear it again so the rest of the test sees plain tabs.
    await page.evaluate(() => window.__neo.app.run('tab.select1'));
    await page.locator('.tab').nth(0).locator('.tab-icon').click();
    await page.waitForSelector('.tab-settings');
    await page.fill('#ts-repo', '');
    await page.fill('#ts-context', '');
    await page.click('.tab-settings .btn.primary');
    await waitFor('panel closes again', async () => page.evaluate(() => !document.querySelector('.tab-settings')));
    await type('clear; echo "push=$(git config --get remote.pushDefault)."\r');
    await waitForScreen(/^push=\.$/m);
    check('clearing the repo puts git push back', true);
    await page.evaluate(() => window.__neo.app.run('tab.select2'));
    await sleep(200);
  }

  // Ask: the search button opens a chat about the tab's folder, answered by
  // the Claude Code CLI (a stand-in here) with read-only tools.
  {
    await page.click('#btn-palette');
    await page.waitForSelector('.ask-panel');
    check('the search button opens Ask', await page.evaluate(() => document.activeElement?.classList.contains('ask-input')));
    await page.fill('.ask-input', 'Where is add defined?');
    await page.keyboard.press('Enter');
    const answered = async () => page.evaluate(() => !document.querySelector('.ask-send.busy')
      && !document.querySelector('.ask-thinking'));
    await waitFor('the answer', answered);
    const shown = await page.evaluate(() => ({
      question: document.querySelector('.ask-bubble')?.textContent,
      tool: document.querySelector('.ask-tools li')?.textContent,
      code: document.querySelector('.ask-answer pre code')?.textContent,
    }));
    check('Ask streams an answer with what it searched', shown.question === 'Where is add defined?'
      && /Searched for add in src/.test(shown.tool) && shown.code.includes('function add'), JSON.stringify(shown));
    await page.fill('.ask-input', 'And again?');
    await page.keyboard.press('Enter');
    await waitFor('follow-up', async () => (await answered()) && page.evaluate(() => /Still/.test(document.querySelectorAll('.ask-answer')[1]?.textContent || '')));
    const calls = fs.readFileSync(path.join(tmp, 'claude-calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const [first, second] = calls;
    const tools = first.args[first.args.indexOf('--tools') + 1];
    check('Ask runs Claude Code read-only, without connectors, in the tab\'s folder', tools === 'Read,Grep,Glob'
      && first.args.includes('--strict-mcp-config') && !first.args.includes('--resume')
      && fs.realpathSync(first.cwd) === fs.realpathSync((await state()).cwd), JSON.stringify({ tools, cwd: first.cwd }));
    check('a follow-up continues the same conversation', second.args[second.args.indexOf('--resume') + 1] === '11111111-2222-3333-4444-555555555555');
    await page.fill('.ask-input', 'please fail');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.ask-error', { timeout: 10000 });
    check('Ask shows Claude Code\'s errors', /Not logged in/.test(await page.textContent('.ask-error')));
    await page.keyboard.press('Escape');
    await waitFor('Ask closes', async () => page.evaluate(() => !document.querySelector('.ask-panel')));
    check('escape closes Ask', true);
  }

  // Dragging a tab: it follows the cursor, and passing the other tab swaps them.
  {
    const order = () => page.evaluate(() => window.__neo.app.workspace.tabs.map((t) => t.id).join());
    const before = await order();
    // Drag the open (new) tab left past the first, then back, so the rest of
    // the test finds the tabs as it left them.
    const drag = async (from, toX) => {
      const box = await page.locator('.tab').nth(from).boundingBox();
      const y = box.y + box.height / 2;
      const grabX = box.x + box.width / 2; // the middle, clear of the settings icon
      await page.mouse.move(grabX, y);
      await page.mouse.down();
      await page.mouse.move(grabX - 30, y, { steps: 4 });
      const moved = (await page.locator('.tab.dragging').boundingBox()).x - box.x;
      lifted.push(await page.evaluate(() => {
        // Solid: the text of tabs it passes over must not show through it.
        const bg = getComputedStyle(document.querySelector('.tab.dragging')).backgroundColor;
        const alpha = bg.startsWith('rgba') ? parseFloat(bg.split(',')[3]) : 1;
        return alpha === 1 ? 'solid' : bg;
      }));
      await page.mouse.move(toX, y, { steps: 10 });
      slid.push(await page.evaluate(() => [...document.querySelectorAll('.tab:not(.dragging)')].some((e) => e.getAnimations().length > 0)));
      await page.mouse.up();
      await sleep(250);
      return moved;
    };
    const lifted = [];
    const slid = [];
    const first = await page.locator('.tab').nth(0).boundingBox();
    const moved = await drag(1, first.x + 10);
    check('a dragged tab follows the cursor', Math.abs(moved + 30) <= 2, `moved ${moved}px for -30px`);
    check('dragging a tab past another reorders them', (await order()) !== before, before);
    const second = await page.locator('.tab').nth(1).boundingBox();
    await drag(0, second.x + second.width - 10);
    check('dragging it back restores the order', (await order()) === before, await order());
    check('a dragged tab is solid, so tabs under it never show through', lifted.every((l) => l === 'solid'), lifted.join());
    check('the tab it passes slides aside instead of jumping', slid.every(Boolean), slid.join());
  }
  await waitForScreen(/% ?$/m);
  check('new tab opens', true);
  await type('printf "line %s\\n" {1..200}\r');
  await waitForScreen(/line 200/);

  // Lots of tabs: the row scrolls instead of pushing past the window.
  for (let i = 0; i < 14; i++) await run('tab.new');
  await waitFor('many tabs', async () => (await state()).tabs === 16);
  await sleep(300);
  const row = await page.evaluate(() => {
    const strip = document.querySelector('#tabstrip');
    const r = strip.getBoundingClientRect();
    const a = document.querySelector('.tab.active').getBoundingClientRect();
    return { scrolls: strip.scrollWidth > strip.clientWidth, inside: r.right <= innerWidth, activeShown: a.left >= r.left - 1 && a.right <= r.right + 1 };
  });
  check('too many tabs scroll inside the window, with the open one in view', row.scrolls && row.inside && row.activeShown, JSON.stringify(row));
  for (let i = 0; i < 14; i++) await run('tab.close');
  await waitFor('back to two tabs', async () => (await state()).tabs === 2);
  await run('term.prevCommand');
  await sleep(150);
  check('jumping to the previous command scrolls up', await page.evaluate(() => {
    const b = window.__neo.app.workspace.activeSession.term.buffer.active;
    return b.viewportY < b.baseY;
  }));
  check('scrolling up shows the jump-to-latest button', await page.evaluate(() => !document.querySelector('.tabview.active .jump-bottom').hidden));
  await run('term.scrollBottom');

  await run('edit.find');
  await page.fill('.find-input', 'line 19');
  await waitFor('find results', async () => /of 11|11 found/.test(await page.textContent('.find-count')));
  check('find counts matches', true, await page.textContent('.find-count'));
  await sleep(150);
  await shot('04-find');
  await page.keyboard.press('Escape');

  await run('palette.open');
  check('the palette backdrop stays inside the window frame', await page.evaluate(() => {
    // In glow mode the window reaches past the frame; nothing may paint there.
    const app = document.querySelector('#app').getBoundingClientRect();
    const p = document.querySelector('#palette').getBoundingClientRect();
    return p.left >= app.left && p.top >= app.top && p.right <= app.right && p.bottom <= app.bottom;
  }));
  await page.fill('.palette-input', 'split');
  const firstItem = await page.textContent('.palette-item.selected .palette-label');
  check('command palette filters commands', /Split/.test(firstItem), firstItem);
  await page.fill('.palette-input', 'theme dracula');
  await sleep(200);
  s = await state();
  check('palette previews a theme while you browse', s.theme === 'dracula' && s.bg === '#282a36', `${s.theme} ${s.bg}`);
  await shot('05-palette-theme-preview');
  await page.keyboard.press('Escape');
  s = await state();
  check('escape puts the old theme back', s.theme === 'neon', s.theme);

  await run('settings.open');
  await page.waitForSelector('.theme-card');
  await sleep(350);
  await shot('06-settings-appearance');
  await page.click('.theme-card[data-theme="daybreak"]');
  s = await waitFor('theme change', async () => {
    const now = await state();
    return now.theme === 'daybreak' ? now : null;
  });
  check('clicking a theme applies it to the whole window', s.bg === '#f7f8fa', s.bg);
  await sleep(300);
  await shot('07-light-theme');
  await page.click('.theme-card[data-theme="neon"]');
  await waitFor('theme back', async () => (await state()).theme === 'neon');

  await page.click('.settings-tab:has-text("Text")');
  await page.waitForSelector('#settings .slider');
  await run('font.increase');
  s = await waitFor('font size', async () => {
    const now = await state();
    return now.fontSize === 14.5 ? now : null;
  });
  check('text size changes live', true);
  await sleep(300);
  await shot('08-settings-text');
  await run('font.reset');
  await page.click('.settings-tab:has-text("Shortcuts")');
  await page.waitForSelector('.key-row');
  await sleep(200);
  await shot('09-settings-shortcuts');
  await page.click('.settings-tab:has-text("Shell")');
  await sleep(200);
  await shot('10-settings-shell');
  await page.click('.settings-tab:has-text("Behavior")');
  await sleep(200);
  await shot('11-settings-behavior');
  await run('settings.open');
  check('settings panel closes', await page.evaluate(() => document.querySelector('#settings').hidden));

  await run('tab.close');
  await waitFor('one tab', async () => (await state()).tabs === 1);
  check('closing a tab returns to the previous one', (await state()).panes === 3);
  await run('pane.close');
  await waitFor('two panes', async () => (await state()).panes === 2);
  check('closing a pane gives its space back', true);

  await type('exit\r');
  await waitFor('pane closes on exit', async () => (await state()).panes === 1);
  check('a pane closes when its shell exits', true);

  // Dragging a tab out of the window: it becomes its own window, with the
  // same running shell and its history.
  {
    await run('tab.new');
    await waitFor('a tab to drag out', async () => (await state()).tabs === 2);
    await waitForScreen(/% ?$/m);
    await type('export TORN=yes-$$; echo torn-$TORN\r');
    await waitForScreen(/^torn-yes-\d+$/m);
    const pid = await page.evaluate(() => window.__neo.app.workspace.activeSession.ptyId);
    const box = await page.locator('.tab').nth(1).boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y + 160, { steps: 10 });
    check('pulling a tab out of the row lifts it as a window preview', await page.evaluate(() => Boolean(document.querySelector('.tear-ghost .tear-window'))));
    await page.mouse.up();
    const other = await waitFor('the new window', async () => (await app.windows()).find((w) => w !== page && !w.isClosed()) || null, 10000);
    await other.waitForSelector('html[data-ready]');
    const moved = await waitFor('the moved tab', async () => other.evaluate(() => {
      const s = window.__neo.app.workspace.activeSession;
      if (!s || s.ptyId === null) return null;
      const b = s.term.buffer.active;
      const lines = [];
      for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? '');
      return { ptyId: s.ptyId, history: lines.some((l) => /^torn-yes-\d+$/.test(l)) };
    }), 10000);
    check('the dragged-out tab opens in its own window with the same shell and history', moved.ptyId === pid && moved.history, JSON.stringify(moved));
    check('the first window keeps its other tab', (await state()).tabs === 1);
    await other.evaluate(() => window.__neo.app.workspace.activeSession.send('echo again-$TORN\r'));
    await waitFor('the moved shell answers', async () => other.evaluate(() => {
      const b = window.__neo.app.workspace.activeSession.term.buffer.active;
      for (let i = 0; i < b.length; i++) if (/^again-yes-\d+$/.test(b.getLine(i)?.translateToString(true) ?? '')) return true;
      return false;
    }), 8000);
    check('the moved shell keeps running in the new window', true);
    await other.evaluate(() => window.neo.window.close({ confirmed: true }));
    await waitFor('the new window closes', async () => (await app.windows()).filter((w) => !w.isClosed()).length === 1, 8000);
  }

  await sleep(500);
  const saved = JSON.parse(fs.readFileSync(path.join(configDir, 'config.json'), 'utf8'));
  check('settings file keeps only what changed', saved.shell?.startIn === home && saved.text === undefined
    && JSON.stringify(saved.appearance) === '{"statusBar":true}',
    JSON.stringify(saved));

  fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify({ ...saved, appearance: { theme: 'nord' } }));
  s = await waitFor('settings file reload', async () => {
    const now = await state();
    return now.theme === 'nord' ? now : null;
  });
  check('editing the settings file by hand applies at once', true);
  await sleep(250);
  await shot('12-nord-from-file');

  s = await state();
  console.log(`\n  renderer: ${s.webgl ? 'WebGL' : 'DOM fallback'}, ${s.cols}x${s.rows}`);
} catch (error) {
  check('run to completion', false, error.stack || String(error));
  try {
    await shot('99-failure');
    console.log(`\n--- screen at failure ---\n${await screen()}\n--- state ---\n${JSON.stringify(await state(), null, 1)}`);
  } catch {
    // The window is gone; nothing more to capture.
  }
}

check('no errors in the window console', problems.length === 0, problems.join('\n        '));
await app.close().catch(() => {});
fs.rmSync(tmp, { recursive: true, force: true });

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed${shots ? `, screenshots in ${shots}` : ''}`);
process.exit(failed.length ? 1 : 0);
