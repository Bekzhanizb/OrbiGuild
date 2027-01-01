import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import { test, type TestContext } from 'node:test';
import { GuildSchema, MAX_MEMBERS, MAX_QUESTS, MemberSchema, QuestSchema } from '@orbiguild/contracts';
import { StorageError, type Storage } from '@orbiguild/storage';
import { assertError, assertGranted, assertNotGranted, JSON_TYPE, ORIGIN, send, setup } from './local-api-harness.js';

const smith = { name: 'Ada', class: 'smith', instructions: 'Be careful.' } as const;
const repair = { title: 'Repair the gate', goal: 'Make it close.', assigneeId: null };

async function paired(t: TestContext, wrap?: (storage: Storage) => Storage) {
  const context = await setup(t, wrap);
  const { token } = await context.grant();
  const authorization = { Authorization: `Bearer ${token}` };
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = authorization) => send(`${context.api.url}/v2${path}`, {
    method,
    headers: { ...headers, ...(body === undefined ? {} : JSON_TYPE) },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  return { ...context, token, authorization, call };
}

const json = (response: { body: string }) => JSON.parse(response.body) as unknown;

test('members and quests are created, read, updated and deleted', async (t) => {
  const { call, storage } = await paired(t);
  const empty = await call('GET', '/guild');
  assert.equal(empty.status, 200);
  assertGranted(empty);
  assert.deepEqual(json(empty), { protocolVersion: 2, members: [], quests: [] });

  const memberId = randomUUID();
  const text = 'Кузнец ⚒️ <b>"\'; DROP TABLE';
  const created = await call('PUT', `/members/${memberId}`, { ...smith, name: `  ${text} ` });
  assert.equal(created.status, 200);
  assertGranted(created);
  const member = MemberSchema.parse(json(created));
  assert.equal(member.id, memberId);
  assert.equal(member.name, text);

  const questId = randomUUID();
  const quest = QuestSchema.parse(json(await call('PUT', `/quests/${questId}`, { ...repair, assigneeId: memberId })));
  assert.deepEqual([quest.id, quest.state, quest.assigneeId], [questId, 'draft', memberId]);
  assert.deepEqual(GuildSchema.parse(json(await call('GET', '/guild'))), { protocolVersion: 2, members: [member], quests: [quest] });

  const updated = MemberSchema.parse(json(await call('PUT', `/members/${memberId}`, { ...smith, class: 'warden' })));
  assert.deepEqual([updated.class, updated.createdAt], ['warden', member.createdAt]);
  const renamed = QuestSchema.parse(json(await call('PUT', `/quests/${questId}`, { ...repair, title: 'Open', assigneeId: memberId })));
  assert.equal(renamed.title, 'Open');

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const deleted = await call('DELETE', `/members/${memberId}`);
    assert.equal(deleted.status, 204);
    assert.equal(deleted.body, '');
    assertGranted(deleted);
  }
  assert.deepEqual(storage.readGuild(), { members: [], quests: [{ ...renamed, assigneeId: null }] });
  for (let attempt = 0; attempt < 2; attempt += 1) assert.equal((await call('DELETE', `/quests/${questId}`)).status, 204);
  assert.deepEqual(storage.readGuild(), { members: [], quests: [] });
});

test('definition routes need a session and a trusted caller', async (t) => {
  const { api, call, storage, authorization } = await paired(t);
  const member = storage.saveMember(randomUUID(), smith);
  const quest = storage.saveQuest(randomUUID(), { ...repair, assigneeId: member.id });
  const before = storage.readGuild();
  const requests = [
    ['GET', '/guild'],
    ['PUT', `/members/${member.id}`, { ...smith, name: 'Changed' }],
    ['PUT', `/members/${randomUUID()}`, smith],
    ['DELETE', `/members/${member.id}`],
    ['PUT', `/quests/${quest.id}`, { ...repair, title: 'Changed' }],
    ['PUT', `/quests/${randomUUID()}`, repair],
    ['DELETE', `/quests/${quest.id}`],
  ] as const;
  for (const [method, path, body] of requests) {
    for (const headers of [{}, { Authorization: `Bearer ${'A'.repeat(43)}` }] as Record<string, string>[]) {
      const response = await call(method, path, body, headers);
      assertError(response, 401, 'unauthorized');
      assertGranted(response);
    }
    const options = {
      method,
      headers: { ...authorization, ...JSON_TYPE },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    };
    for (const response of [
      await send(`${api.url}/v2${path}`, { ...options, origin: 'https://evil.example' }),
      await send(`${api.url}/v2${path}`, { ...options, origin: null }),
      await send(`${api.url}/v2${path}`, { ...options, headers: { ...options.headers, Host: 'evil.example' } }),
    ]) {
      assertError(response, 403, 'forbidden');
      assertNotGranted(response);
    }
  }
  assert.equal((await call('DELETE', '/session')).status, 204);
  for (const [method, path, body] of requests) assertError(await call(method, path, body), 401, 'unauthorized');
  assert.deepEqual(storage.readGuild(), before);
});

test('a session that ends while the body is arriving cannot write', async (t) => {
  for (const end of ['disconnect', 'pair again'] as const) {
    const { api, call, grant, storage, token } = await paired(t);
    const body = JSON.stringify(smith);
    const { host, hostname, port } = new URL(api.url);
    const socket = connect({ host: hostname, port: Number(port) });
    t.after(() => { socket.destroy(); });
    let response = '';
    socket.setEncoding('utf8').on('data', (chunk: string) => { response += chunk; });
    const closed = new Promise<void>((resolve, reject) => { socket.on('end', resolve).on('error', reject); });
    socket.write(`PUT /v2/members/${randomUUID()} HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${ORIGIN}\r\nAuthorization: Bearer ${token}\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body.slice(0, 5)}`);
    // A full round trip lets the runner start on the first request.
    assert.equal((await call('GET', '/status')).status, 200);
    if (end === 'disconnect') assert.equal((await call('DELETE', '/session')).status, 204);
    else await grant();
    socket.write(body.slice(5));
    await closed;
    assert.match(response, /^HTTP\/1\.1 401 /);
    assert.deepEqual(storage.readGuild().members, []);
  }
});

test('invalid bodies are refused and the largest valid text is saved', async (t) => {
  const { api, call, storage, authorization } = await paired(t);
  const member = `/members/${randomUUID()}`;
  const quest = `/quests/${randomUUID()}`;
  const body = JSON.stringify(smith);
  for (const [path, invalid] of [
    [member, body.padEnd(32_769, ' ')], [member, ''], [member, '{'], [member, 'null'], [member, '[]'],
    [member, { ...smith, apiKey: 'x' }], [member, { ...smith, class: 'wizard' }], [member, { ...smith, name: ' ' }],
    [member, { ...smith, id: randomUUID() }], [member, repair],
    [quest, smith], [quest, { ...repair, state: 'running' }], [quest, { ...repair, assigneeId: 'x' }], [quest, { ...repair, goal: '' }],
  ] as const) {
    const response = await call('PUT', path, invalid);
    assertError(response, 400, 'bad_request');
    assertGranted(response);
  }
  const put = (headers: Record<string, string>, path = member) => send(`${api.url}/v2${path}`, { method: 'PUT', body, headers: { ...authorization, ...headers } });
  assertError(await put({ 'Content-Type': 'text/plain' }), 400, 'bad_request');
  assertError(await put({}), 400, 'bad_request');
  assertError(await put({ ...JSON_TYPE, 'Transfer-Encoding': 'chunked' }), 400, 'bad_request');
  assertError(await put(JSON_TYPE, `${member}?x=1`), 400, 'bad_request');
  // Body shape is checked before the credential, as on the other routes.
  assertError(await call('PUT', member, '{', {}), 400, 'bad_request');
  assertError(await call('GET', '/guild?x=1'), 400, 'bad_request');
  assertError(await call('GET', '/guild', '{}'), 400, 'bad_request');
  assertError(await call('DELETE', member, '{}'), 400, 'bad_request');
  assert.deepEqual(storage.readGuild(), { members: [], quests: [] });

  assert.equal((await call('PUT', member, body.padEnd(32_768, ' '))).status, 200);
  const goal = 'я'.repeat(4000);
  const escaped = JSON.stringify({ ...repair, goal }).replaceAll('я', '\\u044f');
  assert.equal(escaped.length > 24_000, true);
  assert.equal(QuestSchema.parse(json(await call('PUT', quest, escaped))).goal, goal);
});

test('a path without a lowercase UUID is not a route, and other methods are refused', async (t) => {
  const { call } = await paired(t);
  const id = randomUUID();
  for (const path of [
    '/members', '/members/', '/members/1', `/members/${id.toUpperCase().replace(/^./, 'A')}`, `/members/${id}/`, `/members/${id}x`,
    `/members/${id}%0A`, `/members/%20${id}`, `/members/${id}/quests`, `/runs/${id}`, `/guild/${id}`, `/quests/${id.slice(1)}`,
  ]) {
    for (const [method, body] of [['PUT', smith], ['DELETE', undefined], ['OPTIONS', undefined]] as const) {
      assertError(await call(method, path, body), 404, 'not_found');
    }
  }
  for (const [path, allowed] of [['/guild', ['GET']], [`/members/${id}`, ['PUT', 'DELETE']], [`/quests/${id}`, ['PUT', 'DELETE']]] as const) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].filter((value) => !(allowed as readonly string[]).includes(value))) {
      const response = await call(method, path);
      assertError(response, 405, 'method_not_allowed');
      assert.equal(response.headers.allow, `${allowed.join(', ')}, OPTIONS`);
    }
    const preflight = await call('OPTIONS', path, undefined, {});
    assert.equal(preflight.status, 204);
    assertGranted(preflight);
    assert.equal(preflight.headers['access-control-allow-methods'], allowed.join(', '));
    assert.equal(preflight.headers['access-control-allow-headers'], 'authorization, content-type');
  }
});

test('record limits and a missing assignee are conflicts', async (t) => {
  const { call, storage } = await paired(t);
  const members = Array.from({ length: MAX_MEMBERS }, () => storage.saveMember(randomUUID(), smith));
  for (let count = 0; count < MAX_QUESTS - 1; count += 1) storage.saveQuest(randomUUID(), repair);
  const extra = await call('PUT', `/members/${randomUUID()}`, smith);
  assertError(extra, 409, 'limit_reached');
  assertGranted(extra);
  assert.equal((await call('PUT', `/members/${members[0]?.id}`, smith)).status, 200);
  assertError(await call('PUT', `/quests/${randomUUID()}`, { ...repair, assigneeId: randomUUID() }), 409, 'unknown_member');
  assert.equal((await call('PUT', `/quests/${randomUUID()}`, repair)).status, 200);
  assertError(await call('PUT', `/quests/${randomUUID()}`, repair), 409, 'limit_reached');
  assert.equal(GuildSchema.parse(json(await call('GET', '/guild'))).quests.length, MAX_QUESTS);
});

test('storage failures give a fixed error and the runner keeps working', async (t) => {
  let failure: Error | null = null;
  const fail = () => { if (failure) throw failure; };
  const { call } = await paired(t, (storage) => ({
    ...storage,
    readGuild: () => { fail(); return storage.readGuild(); },
    saveMember: (...input) => { fail(); return storage.saveMember(...input); },
    deleteMember: (...input) => { fail(); storage.deleteMember(...input); },
    saveQuest: (...input) => { fail(); return storage.saveQuest(...input); },
    deleteQuest: (...input) => { fail(); storage.deleteQuest(...input); },
  }));
  const cause = new Error('INSERT INTO members failed at C:\\Users\\ada\\guild.db for Ada');
  const requests = [
    ['GET', '/guild'],
    ['PUT', `/members/${randomUUID()}`, smith],
    ['PUT', `/quests/${randomUUID()}`, repair],
    ['DELETE', `/members/${randomUUID()}`],
    ['DELETE', `/quests/${randomUUID()}`],
  ] as const;
  for (const error of [new StorageError('storage_failed', cause), new StorageError('unreadable', cause), cause]) {
    failure = error;
    for (const [method, path, body] of requests) {
      const response = await call(method, path, body);
      assert.equal(response.status, 500);
      assert.equal(response.body, '{"error":"storage_failed"}');
      assertGranted(response);
    }
  }
  failure = null;
  for (const [method, path, body] of requests) assert.ok((await call(method, path, body)).status < 300);
});
