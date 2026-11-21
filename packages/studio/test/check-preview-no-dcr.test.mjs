/**
 * A CHECK OF A TOKEN-SCOPED PREVIEW MUST NOT ASK FOR A CLIENT REGISTRATION.
 *
 * A preview address carries its own capability (`/__homie_preview/<token>/`, or `?homie_preview=<token>`), so the
 * studio's MCP endpoint sits under that prefix and needs no bearer. The check used to build the endpoint as
 * `new URL('/mcp', site)`, which drops the prefix: the host answered 401, the SDK ran OAuth discovery and Dynamic
 * Client Registration, and a preview's host — which only answers reads — refused it, so `homie-studio check --url
 * <preview>` died with `Dynamic Client Registration rejected (HTTP 403)` before a browser opened.
 *
 * These tests assert on the TRAFFIC a counting fetch sees, not on a code path: the preview run must make no request
 * to `/register` and none to `/.well-known/oauth-*`, and an ordinary studio address (the control) still makes them,
 * so the assertion can fail.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { connectToolClient, mcpUrlFor, previewBase } from '../lib/tools-cli.mjs';

const TOKEN = 'otovg8o.ERCGwntv7AyxpFsffp-40g';
const PREVIEW = `https://preview-hq.homierocks.dev/__homie_preview/${TOKEN}`;
const MCP_PATH = `/__homie_preview/${TOKEN}/mcp`;

const INITIALIZE = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'studio', version: '1' } };

/** A studio's MCP endpoint as far as the transport can tell, recording every request it is sent. */
function studioFetch(seen, { refuse = false } = {}) {
  return async (input, init) => {
    const request = new Request(input, init);
    const text = request.method === 'POST' ? await request.clone().text() : '';
    const at = new URL(request.url);
    seen.push({ method: request.method, path: at.pathname, url: request.url });
    if (refuse) {
      // An ordinary address with no sign-in: a bearer is wanted, which is what starts discovery and registration.
      return new Response('', { status: 401, headers: { 'www-authenticate': `Bearer resource_metadata="${at.origin}/.well-known/oauth-protected-resource"` } });
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
    const call = JSON.parse(text || '{}');
    if (call.id === undefined || call.id === null) return new Response(null, { status: 202 });
    const result = call.method === 'initialize' ? INITIALIZE
      : call.method === 'tools/call' ? { content: [{ type: 'text', text: '{"token":"check-session"}' }] }
        : {};
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: call.id, result }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

const scratch = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'homie-preview-dcr-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};
const watched = (t, seen, options) => {
  const real = globalThis.fetch;
  globalThis.fetch = studioFetch(seen, options);
  t.after(() => { globalThis.fetch = real; });
};

test('a token-scoped preview connects under its own path, with no registration and no OAuth discovery', async (t) => {
  const root = scratch(t);
  const seen = [];
  watched(t, seen);
  const client = await connectToolClient(root, PREVIEW, { open: () => { throw new Error('browser approval was attempted for a preview'); } });
  try {
    const answer = await client.callTool({ name: 'studio_check_session', arguments: { app: 'hq', role: 'staff', scope: 'check-1' } });
    assert.match(answer.content[0].text, /check-session/, 'the check got its isolated session from the preview');
  } finally { await client.close(); }
  const paths = seen.map((r) => r.path);
  assert.ok(paths.length, 'the client talked to the studio at all');
  assert.ok(paths.every((p) => !/\/register$/.test(p)), `no Dynamic Client Registration: ${paths.join(', ')}`);
  assert.ok(paths.every((p) => !p.startsWith('/.well-known/')), `no OAuth discovery: ${paths.join(', ')}`);
  assert.deepEqual([...new Set(paths)], [MCP_PATH], 'every request went to the preview\'s own MCP endpoint, prefix and all');
});

test('the skip is the address\'s shape, not a flag: both preview forms, and nothing else', () => {
  assert.equal(previewBase(PREVIEW).token, TOKEN);
  assert.equal(previewBase(`${PREVIEW}/`).path, `/__homie_preview/${TOKEN}`);
  assert.equal(mcpUrlFor(PREVIEW).href, `https://preview-hq.homierocks.dev${MCP_PATH}`);
  assert.equal(mcpUrlFor(`${PREVIEW}/hq/play`).pathname, MCP_PATH, 'a path under the preview still resolves to its MCP endpoint');
  assert.equal(mcpUrlFor(`https://hq.homierocks.dev/?homie_preview=${TOKEN}`).pathname, MCP_PATH, 'the query form becomes the path form');
  // Not a preview: an ordinary studio, a short token, a token with a slash in it, a lookalike segment.
  assert.equal(previewBase('https://hq.homierocks.dev'), null);
  assert.equal(previewBase('https://hq.homierocks.dev/__homie_preview/short'), null);
  assert.equal(previewBase('https://hq.homierocks.dev/__homie_preview/a/b/c/d/e/f'), null);
  assert.equal(mcpUrlFor('https://hq.homierocks.dev/hq/play').pathname, '/mcp');
});

test('an ordinary studio address still asks for a registration (the control: the assertion above can fail)', async (t) => {
  const root = scratch(t);
  const seen = [];
  watched(t, seen, { refuse: true });
  await assert.rejects(connectToolClient(root, 'https://studio.example.dev', { open: () => { throw new Error('browser approval was attempted'); } }));
  assert.ok(seen.some((r) => r.path.startsWith('/.well-known/')), `discovery was attempted without a preview token: ${seen.map((r) => r.path).join(', ')}`);
});
