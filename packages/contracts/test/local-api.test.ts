import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LocalErrorSchema,
  LocalStatusSchema,
  PairingGrantSchema,
  PairingRequestSchema,
} from '../src/index.js';

const expiresAt = '2027-01-01T12:00:00.000Z';
const request = { protocolVersion: 1, code: 'ABCDEFGHJK' };
const grant = { protocolVersion: 1, token: `${'aZ09_-'.repeat(7)}x`, scope: 'status:read', expiresAt };
const status = {
  protocolVersion: 1,
  scope: 'status:read',
  expiresAt,
  runner: { stage: 'foundation', state: 'idle', connectedAgents: 0 },
};

test('local API values survive a JSON round trip', () => {
  for (const [schema, value] of [
    [PairingRequestSchema, request],
    [PairingGrantSchema, grant],
    [LocalStatusSchema, status],
  ] as const) {
    const received: unknown = JSON.parse(JSON.stringify(value));
    assert.deepEqual(schema.parse(received), value);
  }
});

test('local API values reject other versions, extra fields and wider scopes', () => {
  for (const [schema, value] of [
    [PairingRequestSchema, request],
    [PairingGrantSchema, grant],
    [LocalStatusSchema, status],
  ] as const) {
    assert.equal(schema.safeParse({ ...value, protocolVersion: 2 }).success, false);
    assert.equal(schema.safeParse({ ...value, extra: true }).success, false);
  }
  for (const [schema, value] of [[PairingGrantSchema, grant], [LocalStatusSchema, status]] as const) {
    assert.equal(schema.safeParse({ ...value, scope: 'tasks:run' }).success, false);
    assert.equal(schema.safeParse({ ...value, expiresAt: 'tomorrow' }).success, false);
  }
  assert.equal(LocalStatusSchema.safeParse({
    ...status, runner: { ...status.runner, connectedAgents: 1 },
  }).success, false);
});

test('codes and tokens must have the exact length and alphabet', () => {
  for (const code of ['ABCDEFGHJ', 'ABCDEFGHJKM', 'ABCDEFGHJI', 'ABCDEFGHJL', 'ABCDEFGHJO', 'ABCDEFGHJU', 'abcdefghjk', 'ABCDE-FGHJK', 'ABCDEFGHJK\n']) {
    assert.equal(PairingRequestSchema.safeParse({ ...request, code }).success, false, JSON.stringify(code));
  }
  for (const token of ['', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}=`]) {
    assert.equal(PairingGrantSchema.safeParse({ ...grant, token }).success, false);
  }
});

test('local errors have a bounded vocabulary', () => {
  for (const error of ['bad_request', 'forbidden', 'not_found', 'method_not_allowed', 'pairing_failed', 'unauthorized']) {
    assert.deepEqual(LocalErrorSchema.parse({ error }), { error });
  }
  assert.equal(LocalErrorSchema.safeParse({ error: 'expired' }).success, false);
  assert.equal(LocalErrorSchema.safeParse({ error: 'unauthorized', token: 'private' }).success, false);
});
