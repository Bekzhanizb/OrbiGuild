import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PairingGrantSchema, PairingRequestSchema } from '@orbiguild/contracts';
import { createPairing } from '../src/pairing.js';

const MINUTE = 60_000;

function setup() {
  let time = Date.parse('2027-01-01T12:00:00.000Z');
  const codes: string[] = [];
  const pairing = createPairing({ onCode: (code) => codes.push(code), now: () => time });
  return {
    pairing,
    codes,
    advance: (milliseconds: number) => { time += milliseconds; },
    current: () => {
      const code = codes.at(-1);
      assert.ok(code);
      return code;
    },
    wrong: () => (codes.at(-1) === '0000000000' ? '1111111111' : '0000000000'),
  };
}

function grantFor({ pairing, current }: ReturnType<typeof setup>) {
  const grant = pairing.pair(current());
  assert.ok(grant);
  return grant;
}

test('a correct code grants one status-only session and cannot be reused', () => {
  const context = setup();
  const code = context.current();
  assert.equal(PairingRequestSchema.safeParse({ protocolVersion: 1, code }).success, true);
  const grant = grantFor(context);
  assert.deepEqual(PairingGrantSchema.parse(grant), grant);
  assert.equal(grant.expiresAt, '2027-01-01T13:00:00.000Z');
  assert.deepEqual(context.pairing.authorize(grant.token), { expiresAt: grant.expiresAt });
  assert.equal(context.codes.length, 2);
  assert.notEqual(context.current(), code);
  assert.equal(context.pairing.pair(code), null);
  // A failed attempt does not disturb the existing session.
  assert.ok(context.pairing.authorize(grant.token));
});

test('five failures rotate the code', () => {
  const context = setup();
  const original = context.current();
  for (let attempt = 1; attempt <= 4; attempt += 1) assert.equal(context.pairing.pair(context.wrong()), null);
  assert.equal(context.codes.length, 1);
  assert.equal(context.pairing.pair(context.wrong()), null);
  assert.equal(context.codes.length, 2);
  assert.equal(context.pairing.pair(original), null);
  // The failure count restarts with each code: that attempt was the first of five.
  for (let attempt = 1; attempt <= 3; attempt += 1) context.pairing.pair(context.wrong());
  assert.equal(context.codes.length, 2);
  assert.ok(context.pairing.pair(context.current()));
});

test('an expired code fails and a different code is issued', () => {
  const context = setup();
  const original = context.current();
  context.advance(10 * MINUTE);
  assert.equal(context.codes.length, 1);
  assert.equal(context.pairing.pair(original), null);
  assert.equal(context.codes.length, 2);
  assert.notEqual(context.current(), original);
  context.advance(10 * MINUTE - 1);
  assert.ok(context.pairing.pair(context.current()));
});

test('a session expires after 60 minutes', () => {
  const context = setup();
  const { token } = grantFor(context);
  context.advance(60 * MINUTE - 1);
  assert.ok(context.pairing.authorize(token));
  context.advance(1);
  assert.equal(context.pairing.authorize(token), null);
  assert.equal(context.pairing.revoke(token), false);
});

test('a new pairing invalidates the previous token', () => {
  const context = setup();
  const first = grantFor(context);
  const second = grantFor(context);
  assert.notEqual(first.token, second.token);
  assert.equal(context.pairing.authorize(first.token), null);
  assert.equal(context.pairing.revoke(first.token), false);
  assert.ok(context.pairing.authorize(second.token));
});

test('a revoked token no longer authorizes', () => {
  const context = setup();
  const { token } = grantFor(context);
  for (const invalid of ['', 'x', `${token}x`, 'A'.repeat(43)]) {
    assert.equal(context.pairing.authorize(invalid), null);
    assert.equal(context.pairing.revoke(invalid), false);
  }
  assert.equal(context.pairing.revoke(token), true);
  assert.equal(context.pairing.revoke(token), false);
  assert.equal(context.pairing.authorize(token), null);
});
