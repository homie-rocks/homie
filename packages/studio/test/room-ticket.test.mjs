/**
 * Room tickets, the studio Worker's half (worker/office.mjs `verifyRoomTicket`, beside `ticketSub`).
 *
 * The ticket is minted by Managed (`managed/src/identity/room-ticket.mjs`) and checked here with the platform public
 * key. The fixed `KNOWN` ticket and public key are the same cross-repo vector the Managed test uses, so this file
 * proves the studio Worker accepts what Managed makes, and refuses everything a presence ticket must not be: another
 * studio, game or room, an expired one, a tampered one, or one signed by another key. A studio with no
 * `HOMIE_ROOM_TICKET_PUBLIC` answers `no-key`, so the self-hosted path is unaffected.
 * Run: node --test packages/studio/test/room-ticket.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyRoomTicket } from '../worker/office.mjs';

const PUBLIC = 'fb5bcb66c80e5c5ee1a68b30cba628a85d3f6d5dc3eb76e21252a94dd1fb2278';
const STUDIO = 's-0123456789abcdef01234567';
const NOW = 1_700_000_000_000;
const KNOWN = 'rt1.eyJ2IjoxLCJhdWQiOiJzLTAxMjM0NTY3ODlhYmNkZWYwMTIzNDU2NyIsImciOiJvd2wtcnVuIiwiciI6InB1Yi0xIiwibiI6IkhvbWllIiwianRpIjoiMDAxMTIyMzM0NDU1NjY3Nzg4OTlhYWJiY2NkZGVlZmYiLCJpYXQiOjE3MDAwMDAwMDAwMDAsImV4cCI6MTcwMDAwMDEyMDAwMH0.gbQqYxuOSJr3NEq2K1h2FlLdS9LAFd3Jy5I6aqU4eYB6sf_i5ySnB4V9RDXY49c19GHja9OMPOwGgLvWOxfBDQ';
const env = { HOMIE_ROOM_TICKET_PUBLIC: PUBLIC };
const WHERE = { studio: STUDIO, game: 'owl-run', room: 'pub-1' };

test('a Managed-minted ticket is accepted for its own studio, game and room', async () => {
  assert.deepEqual(await verifyRoomTicket(env, KNOWN, WHERE, NOW + 1000), { ok: true, name: 'Homie', jti: '00112233445566778899aabbccddeeff' });
});

test('another studio, game or room is refused', async () => {
  assert.deepEqual(await verifyRoomTicket(env, KNOWN, { ...WHERE, studio: 's-ffffffffffffffffffffffff' }, NOW), { ok: false, reason: 'studio' });
  assert.deepEqual(await verifyRoomTicket(env, KNOWN, { ...WHERE, game: 'night-vault' }, NOW), { ok: false, reason: 'game' });
  assert.deepEqual(await verifyRoomTicket(env, KNOWN, { ...WHERE, room: 'pub-2' }, NOW), { ok: false, reason: 'room' });
});

test('an expired ticket is refused', async () => {
  assert.deepEqual(await verifyRoomTicket(env, KNOWN, WHERE, NOW + 120000), { ok: false, reason: 'expired' });
});

test('a tampered ticket is refused', async () => {
  const [prefix, body, sig] = KNOWN.split('.');
  const flipped = body.slice(0, -1) + (body.at(-1) === 'A' ? 'B' : 'A');
  assert.deepEqual(await verifyRoomTicket(env, `${prefix}.${flipped}.${sig}`, WHERE, NOW), { ok: false, reason: 'signature' });
  const badSig = sig.slice(0, -1) + (sig.at(-1) === 'A' ? 'B' : 'A');
  assert.deepEqual(await verifyRoomTicket(env, `${prefix}.${body}.${badSig}`, WHERE, NOW), { ok: false, reason: 'signature' });
});

test('a ticket signed by another key is refused', async () => {
  const other = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const otherPublic = [...new Uint8Array(await crypto.subtle.exportKey('raw', other.publicKey))].map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.deepEqual(await verifyRoomTicket({ HOMIE_ROOM_TICKET_PUBLIC: otherPublic }, KNOWN, WHERE, NOW), { ok: false, reason: 'signature' });
});

test('no public key, or a malformed one, answers no-key (self-hosted is unaffected)', async () => {
  assert.deepEqual(await verifyRoomTicket({}, KNOWN, WHERE, NOW), { ok: false, reason: 'no-key' });
  assert.deepEqual(await verifyRoomTicket({ HOMIE_ROOM_TICKET_PUBLIC: 'not-a-key' }, KNOWN, WHERE, NOW), { ok: false, reason: 'no-key' });
});

test('a malformed ticket answers shape', async () => {
  assert.deepEqual(await verifyRoomTicket(env, 'garbage', WHERE, NOW), { ok: false, reason: 'shape' });
  assert.deepEqual(await verifyRoomTicket(env, 'rt1.@@@.@@@', WHERE, NOW), { ok: false, reason: 'shape' });
});
