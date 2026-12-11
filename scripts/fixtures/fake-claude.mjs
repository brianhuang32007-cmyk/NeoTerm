#!/usr/bin/env node
// A stand-in for the `claude` CLI, used by the smoke test (NEOTERM_CLAUDE_BIN)
// so Ask can be tested without a Claude account or network. It records how
// it was called and replies with the stream-json events the real CLI sends.

import fs from 'node:fs';

const args = process.argv.slice(2);
const prompt = args[args.indexOf('-p') + 1] || '';
if (process.env.NEOTERM_FAKE_CLAUDE_LOG) {
  fs.appendFileSync(process.env.NEOTERM_FAKE_CLAUDE_LOG, `${JSON.stringify({ args, cwd: process.cwd() })}\n`);
}
const resumed = args.includes('--resume');
const session = resumed ? args[args.indexOf('--resume') + 1] : '11111111-2222-3333-4444-555555555555';
const out = (e) => process.stdout.write(`${JSON.stringify({ ...e, session_id: session })}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

out({ type: 'system', subtype: 'init', cwd: process.cwd(), tools: ['Glob', 'Grep', 'Read'] });
if (/fail/i.test(prompt)) {
  out({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Not logged in. Run claude to sign in.' });
  process.exitCode = 1; // not process.exit(): that can cut off the piped output above
} else {
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Grep', input: { pattern: 'add', path: `${process.cwd()}/src` } }] } });
  await sleep(150);
  out({ type: 'stream_event', event: { type: 'message_start' } });
  const answer = resumed ? 'Still `src/math.js`.' : 'It is defined in `src/math.js`:\n\n```js\nexport function add(a, b) {}\n```';
  for (const piece of answer.match(/.{1,12}/gs)) {
    out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: piece } } });
    await sleep(20);
  }
  out({ type: 'result', subtype: 'success', is_error: false, result: answer });
}
