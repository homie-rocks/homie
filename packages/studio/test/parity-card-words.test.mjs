/*
 * The card bridge must never say a thing is finished when it has no words for it.
 *
 * Why this test exists: an approval / "needs you" card with no words of its own rendered "Done." — a
 * finished-reading word produced by the dependency, not by the card (ISSUES.md row #1, B14). `mcp/ui/bridge.js`
 * had `words(S.result) || 'Done.'`, and managed's `tools/agent/embed-cards.mjs` copies that file verbatim into
 * `src/agent/chat-cards.mjs`, so every regeneration reproduced the same word and three renderer fixes missed it.
 *
 * The rule it pins: the bridge is transport and layout; words are the card's. An answer that brought no words
 * shows no words (silence), unless the card supplies its own for that case (`spec.empty`). The bridge has no word
 * of its own that may read as finished — silence and "needs you" are both honest, "Done." is not.
 *
 * Black box: it loads the shipped bridge.js into a minimal DOM and drives the real message protocol, so it fails
 * on the behaviour and not on the shape of the source. It runs here against the installed package, and upstream
 * in `packages/studio/test/` against the source file.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

// The version that carries the fix. Before it the behaviour is the known break: the test reports what it saw and
// stays TODO rather than failing, so this studio's suite is honest about a dependency that has not shipped yet,
// and the assertion arms itself the moment the pin moves.
const FIXED_IN = '0.58.31';

// What "carries the fix" means, written down, because a version number is a claim about a moment and nothing here
// can check it: at 0.58.30 (upstream main b2bbcab3, measured 2026-11-22) the bridge still has BOTH of these, and the
// fix is two edits, not one — `words(S.result) || 'Done.'` (bridge.js:95) and `j.state || 'done'` (bridge.js:81,
// the default state that makes a job with no state read as finished). A release that lands only the first still
// fails the third test below. If that happens, the honest move is to fix the bridge, not to move FIXED_IN: a bumped
// pin hides a broken release instead of reporting it.
const ARMED_CLAIM =
  `arms at ${FIXED_IN}, which must drop both the finished-word fallback and the default job state`;
const DID_NOT_CARRY =
  ` did not carry the fix: bridge.js still says a finished word for an answer with none. Fix the bridge; do not move FIXED_IN to hide it.`;

const here = dirname(fileURLToPath(import.meta.url));
const bridgePath = [
  process.env.HOMIE_BRIDGE,
  join(here, '../mcp/ui/bridge.js'), // upstream: packages/studio/test/
  join(here, '../node_modules/@homie-rocks/studio/mcp/ui/bridge.js'), // a studio that installed the toolkit
].filter(Boolean).find((p) => existsSync(p));

if (!bridgePath) throw new Error('parity-card-words: no mcp/ui/bridge.js found to test');
const source = readFileSync(bridgePath, 'utf8');
const version = JSON.parse(readFileSync(join(dirname(bridgePath), '../../package.json'), 'utf8')).version;

function cmp(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
const fixed = cmp(version, FIXED_IN) >= 0;

// --- the smallest DOM the bridge needs, and nothing more ------------------------------------------------
let doc;
function node(tag) {
  const n = {
    tagName: tag, className: '', id: '', style: {}, children: [], _text: '',
    classList: { add: (c) => { n.className = (n.className ? n.className + ' ' : '') + c; } },
    appendChild(c) { n.children.push(c); return c; },
    insertBefore(c) { n.children.push(c); return c; },
    replaceWith(c) { doc.root = c; },
    remove() {},
    setAttribute(k, v) { n['@' + k] = v; },
    getBoundingClientRect() { return { width: 0, height: 0 }; },
  };
  Object.defineProperty(n, 'textContent', {
    get() { return n.children.length ? n.children.map((c) => c.textContent).join(' ') : n._text; },
    set(v) { n._text = String(v); n.children.length = 0; },
  });
  return n;
}

function load() {
  doc = { root: node('div'), head: node('head'), documentElement: node('html'), listeners: {} };
  doc.root.id = 'root';
  doc.createElement = (tag) => node(tag);
  doc.getElementById = (id) => (id === 'root' ? doc.root : null);
  doc.addEventListener = (type, fn) => { (doc.listeners[type] ||= []).push(fn); };

  const posted = [];
  const win = {
    parent: { postMessage: (m) => posted.push(m) },
    listeners: {},
    innerWidth: 400,
    addEventListener(type, fn) { (win.listeners[type] ||= []).push(fn); },
  };
  const ctx = {
    window: win, document: doc,
    requestAnimationFrame: (fn) => { fn(); return 1; },
    // No real timers: the bridge arms a 65 s rpc timeout on every call, and one left running hangs the test.
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  return { Card: ctx.Card, posted, deliver: (data) => { for (const fn of win.listeners.message || []) fn({ source: win.parent, data }); } };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// Drive the real protocol: start the card, answer ui/initialize, deliver one tool result, read the card's words.
async function cardText(spec, result) {
  const { Card, posted, deliver } = load();
  Card.start(spec);
  const init = posted.find((m) => m.method === 'ui/initialize');
  assert.ok(init, 'the bridge must ask the host to initialize');
  deliver({ jsonrpc: '2.0', id: init.id, result: { hostCapabilities: {}, hostContext: {} } });
  await tick();
  deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: result });
  await tick();
  return doc.root.textContent.trim();
}

const plain = { kind: 'gate', label: 'Gate', render: () => node('main') };
const noWords = { content: [], structuredContent: {} };

// --- the row itself ------------------------------------------------------------------------------------
test('a card with no words for an answer shows no finished word', async (t) => {
  const seen = await cardText(plain, noWords);
  if (!fixed) {
    t.diagnostic(`${bridgePath} (${version}) says "${seen}" — the break this test was written for.`);
    t.todo(ARMED_CLAIM);
    return;
  }
  assert.doesNotMatch(seen, /done/i, `${version}${DID_NOT_CARRY} got "${seen}"`);
  assert.match(seen, /Gate/, 'the card still shows which card it is');
});

test('a card may supply its own words for an answer with none', async (t) => {
  if (!fixed) return t.todo(ARMED_CLAIM);
  const seen = await cardText({ ...plain, empty: 'Waiting for you.' }, noWords);
  assert.match(seen, /Waiting for you\./);
  assert.doesNotMatch(seen, /done/i);
});

test('a job that has not reported a state does not read as done', async (t) => {
  if (!fixed) return t.todo(ARMED_CLAIM);
  const seen = await cardText(plain, { content: [], structuredContent: { kind: 'job', label: 'Build' } });
  assert.doesNotMatch(seen, /done/i, `${version}${DID_NOT_CARRY} got "${seen}"`);
});

// --- what must not change ------------------------------------------------------------------------------
test('an answer with words still shows them', async () => {
  const seen = await cardText(plain, { content: [{ type: 'text', text: 'Built, live at the preview.' }] });
  assert.match(seen, /Built, live at the preview\./);
});

test('an error with no words still says it did not work, never that it did', async () => {
  const seen = await cardText(plain, { isError: true, content: [] });
  assert.match(seen, /That did not work\./);
  // "Not done" is the opposite of finished: the 0.58.30 bridge renders it as the pill on an errored result
  // (mcp/ui/bridge.js:94, `pill('Not done', 'bad')`). Take that phrase out, then forbid the finished word in what is
  // left — so the honest wording is not a false red (it was, until 2026-11-22) and a real "Done." on an error still
  // is one (bridge.js:95, `words(S.result) || 'Done.'`).
  assert.doesNotMatch(seen.replace(/not done/gi, ''), /done/i, `an error must never read as finished, got "${seen}"`);
});
