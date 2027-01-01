import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { createRunnerClient } from '../src/runner-client.js';

const TOKEN = 'T'.repeat(43);
const CODE = 'ABCDEFGHJK';
const inOneHour = () => new Date(Date.now() + 3_600_000).toISOString();
const grant = (expiresAt = inOneHour()) => ({ protocolVersion: 2, token: TOKEN, scopes: ['status:read', 'definitions:write'], expiresAt });
const status = () => ({
  protocolVersion: 2,
  scopes: ['status:read', 'definitions:write'],
  expiresAt: inOneHour(),
  runner: { stage: 'foundation', state: 'idle', connectedAgents: 0 },
});
const json = (body: unknown, code = 200) => new Response(JSON.stringify(body), { status: code });
const empty = () => new Response(null, { status: 204 });

type Call = { route: string; init: RequestInit };
type Handler = (init: RequestInit) => Response | Promise<Response>;

function stubFetch(handlers: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'http://127.0.0.1:4320');
    const route = `${init.method} ${url.pathname}`;
    calls.push({ route, init });
    const handler = handlers[route];
    if (!handler) throw new TypeError('Failed to fetch');
    return handler(init);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

test('client normalizes a typed code and sends no ambient credentials', async () => {
  const { calls, fetchImpl } = stubFetch({ 'POST /v2/pairing': () => json(grant(), 201) });
  const result = await createRunnerClient(fetchImpl).pair(' abcde-fghjk ');
  assert.ok(result.ok);
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { protocolVersion: 2, code: CODE });
  assert.equal(calls[0]?.init.credentials, 'omit');
  assert.equal(new Headers(calls[0]?.init.headers).get('content-type'), 'application/json');
});

test('client refuses an impossible code without contacting the runner', async () => {
  const { calls, fetchImpl } = stubFetch({});
  for (const code of ['', 'ABC', 'ABCDEFGHIJ', `${CODE}1`]) {
    assert.deepEqual(await createRunnerClient(fetchImpl).pair(code), { ok: false, reason: 'pairing_failed' });
  }
  assert.equal(calls.length, 0);
});

test('client rejects responses outside the contract and maps known failures', async () => {
  const read = (handler: Handler) => createRunnerClient(stubFetch({ 'GET /v2/status': handler }).fetchImpl).status(TOKEN);
  assert.ok((await read(() => json(status()))).ok);
  const invalid = { ok: false, reason: 'invalid_response' };
  assert.deepEqual(await read(() => json({ ...status(), extra: true })), invalid);
  assert.deepEqual(await read(() => new Response('<html>')), invalid);
  assert.deepEqual(await read(() => json({ error: 'forbidden' }, 403)), invalid);
  assert.deepEqual(await read(() => json({ error: 'made_up' }, 401)), invalid);
  assert.deepEqual(await read(() => json({ error: 'unauthorized' }, 401)), { ok: false, reason: 'unauthorized' });
  assert.deepEqual(await read(() => { throw new TypeError('Failed to fetch'); }), { ok: false, reason: 'unreachable' });
});

const ID = '0b9f6c1e-7d52-4c0a-9a3e-2f1d5b8c7e60';
const member = { id: ID, name: 'Ada', class: 'smith' as const, instructions: '', createdAt: inOneHour(), updatedAt: inOneHour() };
const quest = { id: ID, title: 'Map', goal: 'Draw it', assigneeId: null, state: 'draft', createdAt: inOneHour(), updatedAt: inOneHour() };
const memberInput = { name: 'Ada', class: 'smith' as const, instructions: '' };
const questInput = { title: 'Map', goal: 'Draw it', assigneeId: null };

test('definition methods use their own routes, the bearer token and no ambient credentials', async () => {
  const guild = { protocolVersion: 2, members: [member], quests: [quest] };
  const { calls, fetchImpl } = stubFetch({
    'GET /v2/guild': () => json(guild),
    [`PUT /v2/members/${ID}`]: () => json(member),
    [`PUT /v2/quests/${ID}`]: () => json(quest),
    [`DELETE /v2/members/${ID}`]: empty,
    [`DELETE /v2/quests/${ID}`]: empty,
  });
  const client = createRunnerClient(fetchImpl);
  assert.deepEqual(await client.guild(TOKEN), { ok: true, value: guild });
  assert.deepEqual(await client.saveMember(TOKEN, ID, memberInput), { ok: true, value: member });
  assert.deepEqual(await client.saveQuest(TOKEN, ID, questInput), { ok: true, value: quest });
  assert.deepEqual(await client.deleteMember(TOKEN, ID), { ok: true, value: null });
  assert.deepEqual(await client.deleteQuest(TOKEN, ID), { ok: true, value: null });
  assert.equal(calls.length, 5);
  for (const { route, init } of calls) {
    assert.equal(init.credentials, 'omit');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${TOKEN}`);
    assert.equal(headers.get('content-type'), route.startsWith('PUT') ? 'application/json' : null);
  }
  assert.deepEqual(JSON.parse(String(calls[1]?.init.body)), memberInput);
  assert.deepEqual(JSON.parse(String(calls[2]?.init.body)), questInput);
});

test('client rejects records outside the contract and maps definition failures', async () => {
  const save = (handler: Handler) => createRunnerClient(stubFetch({ [`PUT /v2/quests/${ID}`]: handler }).fetchImpl)
    .saveQuest(TOKEN, ID, questInput);
  const failure = (reason: string) => ({ ok: false, reason });
  assert.deepEqual(await save(() => json({ ...quest, state: 'running' })), failure('invalid_response'));
  assert.deepEqual(await save(() => json({ quest })), failure('invalid_response'));
  assert.deepEqual(await save(empty), failure('invalid_response'));
  assert.deepEqual(await save(() => json({ error: 'limit_reached' }, 409)), failure('limit_reached'));
  assert.deepEqual(await save(() => json({ error: 'unknown_member' }, 409)), failure('unknown_member'));
  assert.deepEqual(await save(() => json({ error: 'storage_failed' }, 500)), failure('storage_failed'));
  assert.deepEqual(await save(() => json({ error: 'storage_failed' }, 409)), failure('invalid_response'));
  assert.deepEqual(await save(() => json({ error: 'unauthorized' }, 401)), failure('unauthorized'));
});

// React DOM looks for a window when it is first imported, so the globals come first.
const scope = globalThis as unknown as Record<string, unknown>;
const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
const previous = names.map((name) => scope[name]);
let dom: JSDOM;
let root: Root;

beforeEach(() => {
  dom = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1:5173/' });
  scope.window = dom.window;
  scope.document = dom.window.document;
  scope.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  dom.window.close();
});
after(() => names.forEach((name, index) => { scope[name] = previous[index]; }));

const text = () => dom.window.document.body.textContent ?? '';
const announced = () => dom.window.document.querySelector('[aria-live="polite"]')?.textContent ?? '';
const button = (name: string) => [...dom.window.document.querySelectorAll('button')].find((item) => item.textContent === name);

async function render(handlers: Record<string, Handler>) {
  const stub = stubFetch(handlers);
  const { createRoot } = await import('react-dom/client');
  const { App } = await import('../src/App.js');
  root = createRoot(dom.window.document.getElementById('root') as HTMLElement);
  await act(async () => root.render(createElement(App, { client: createRunnerClient(stub.fetchImpl) })));
  return stub;
}

async function click(name: string) {
  const target = button(name);
  assert.ok(target, `missing button ${name}`);
  await act(async () => { target.click(); });
}

async function submitCode() {
  const input = dom.window.document.querySelector('input');
  assert.ok(input);
  assert.ok(dom.window.document.querySelector(`label[for="${input.id}"]`));
  input.value = 'abcde-fghjk';
  await click('Pair');
}

const working = (): Record<string, Handler> => ({
  'POST /v2/pairing': () => json(grant(), 201),
  'GET /v2/status': () => json(status()),
  'GET /v2/guild': () => json({ protocolVersion: 2, members: [], quests: [] }),
  'DELETE /v2/session': empty,
});

function assertUnpaired() {
  assert.doesNotMatch(text(), /Runner paired/);
  assert.ok(dom.window.document.querySelector('input'));
}

test('the page contacts nothing until a code is submitted', async () => {
  const { calls } = await render(working());
  assert.equal(calls.length, 0);
  assertUnpaired();
});

test('pairing shows the checked runner without claiming agents', async () => {
  await render(working());
  await submitCode();
  assert.match(text(), /Runner paired/);
  assert.match(text(), /Last checked/);
  assert.equal(dom.window.document.querySelector('h1')?.textContent, 'Foundation / No connected agents');
  assert.equal(dom.window.document.activeElement?.textContent, 'Runner paired');
});

test('a refused code and an absent runner are explained', async () => {
  await render({ 'POST /v2/pairing': () => json({ error: 'pairing_failed' }, 401) });
  await submitCode();
  assertUnpaired();
  assert.match(announced(), /code did not work/);
  await act(async () => root.unmount());
  await render({});
  await submitCode();
  assertUnpaired();
  assert.match(announced(), /could not be reached/);
});

test('refresh stops claiming a connection when the runner is gone or ended the session', async () => {
  const failures: Handler[] = [
    () => { throw new TypeError('Failed to fetch'); },
    () => json({ error: 'unauthorized' }, 401),
  ];
  for (const failure of failures) {
    const handlers = working();
    await render(handlers);
    await submitCode();
    assert.match(text(), /Runner paired/);
    handlers['GET /v2/status'] = failure;
    await click('Refresh');
    assertUnpaired();
    assert.notEqual(announced(), '');
    await act(async () => root.unmount());
  }
});

test('an expired session stops being shown as paired', async () => {
  const expiresAt = new Date(Date.now() + 200).toISOString();
  await render({
    ...working(),
    'POST /v2/pairing': () => json(grant(expiresAt), 201),
    'GET /v2/status': () => json({ ...status(), expiresAt }),
  });
  await submitCode();
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
  assertUnpaired();
  assert.match(announced(), /expired/);
});

test('cancel aborts a pending request and returns to the form', async () => {
  const { calls } = await render({
    'POST /v2/pairing': (init) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }),
  });
  await submitCode();
  await click('Cancel');
  assert.equal(calls[0]?.init.signal?.aborted, true);
  assertUnpaired();
  assert.ok(button('Pair'));
  assert.match(announced(), /cancelled/);
});

test('a grant that arrives after cancel is revoked and never shown', async () => {
  let answer: (response: Response) => void = () => undefined;
  const { calls } = await render({
    ...working(),
    'POST /v2/pairing': () => new Promise((resolve) => { answer = resolve; }),
  });
  await submitCode();
  await click('Cancel');
  await act(async () => { answer(json(grant(), 201)); });
  assertUnpaired();
  assert.equal(calls.at(-1)?.route, 'DELETE /v2/session');
});

test('disconnect returns to the form even if the runner is unreachable', async () => {
  const handlers = working();
  const { calls } = await render(handlers);
  await submitCode();
  await click('Disconnect');
  assertUnpaired();
  assert.equal(calls.at(-1)?.route, 'DELETE /v2/session');
  assert.match(announced(), /Disconnected/);

  await submitCode();
  delete handlers['DELETE /v2/session'];
  await click('Disconnect');
  assertUnpaired();
  assert.match(announced(), /could not confirm/);
});

test('token never reaches the DOM or web storage', async () => {
  await render(working());
  await submitCode();
  assert.match(text(), /Runner paired/);
  assert.ok(!dom.serialize().includes(TOKEN));
  assert.equal(dom.window.localStorage.length, 0);
  assert.equal(dom.window.sessionStorage.length, 0);
  assert.equal(dom.window.document.cookie, '');
  assert.ok(!dom.window.location.href.includes(TOKEN));
});

// A stand-in for any component that saves through the session.
async function renderSaver(handlers: Record<string, Handler>) {
  const stub = stubFetch(handlers);
  const client = createRunnerClient(stub.fetchImpl);
  const { createRoot } = await import('react-dom/client');
  const { ConnectionPanel } = await import('../src/ConnectionPanel.js');
  const { useRunnerSession } = await import('../src/session.js');
  const reasons: string[] = [];
  const exposed: unknown[] = [];
  function Saver() {
    const session = useRunnerSession(client);
    exposed.push(session);
    const save = async () => {
      const result = await session.call((token) => client.saveMember(token, ID, memberInput));
      reasons.push(result.ok ? 'saved' : result.reason);
    };
    return createElement('div', null,
      createElement(ConnectionPanel, { session }),
      createElement('button', { type: 'button', onClick: () => void save() }, 'Save'));
  }
  root = createRoot(dom.window.document.getElementById('root') as HTMLElement);
  await act(async () => root.render(createElement(Saver)));
  return { ...stub, reasons, exposed };
}
const SAVE = `PUT /v2/members/${ID}`;

test('a save that finds the session or the runner gone returns the page to the pairing form', async () => {
  const failures: [Handler, string][] = [
    [() => json({ error: 'unauthorized' }, 401), 'unauthorized'],
    [() => { throw new TypeError('Failed to fetch'); }, 'unreachable'],
  ];
  for (const [failure, reason] of failures) {
    const { reasons } = await renderSaver({ ...working(), [SAVE]: failure });
    await submitCode();
    assert.match(text(), /Runner paired/);
    await click('Save');
    assertUnpaired();
    assert.notEqual(announced(), '');
    assert.deepEqual(reasons, [reason]);
    await act(async () => root.unmount());
  }
});

test('other save failures keep the pairing', async () => {
  const handlers = working();
  const { reasons } = await renderSaver(handlers);
  await submitCode();
  for (const [error, code] of [['storage_failed', 500], ['limit_reached', 409], ['unknown_member', 409]] as const) {
    handlers[SAVE] = () => json({ error }, code);
    await click('Save');
    assert.equal(reasons.at(-1), error);
    assert.match(text(), /Runner paired/);
  }
});

test('a call without a pairing contacts nothing', async () => {
  const { calls, reasons } = await renderSaver(working());
  await click('Save');
  assert.equal(calls.length, 0);
  assert.deepEqual(reasons, ['unauthorized']);
});

test('a late failure from an earlier pairing does not end the new one', async () => {
  let answer: (response: Response) => void = () => undefined;
  let granted = 0;
  const { reasons } = await renderSaver({
    ...working(),
    'POST /v2/pairing': () => json({ ...grant(), token: String(granted += 1).repeat(43) }, 201),
    [SAVE]: () => new Promise((resolve) => { answer = resolve; }),
  });
  await submitCode();
  await click('Save');
  await click('Disconnect');
  await submitCode();
  await act(async () => { answer(json({ error: 'unauthorized' }, 401)); });
  assert.deepEqual(reasons, ['unauthorized']);
  assert.match(text(), /Runner paired/);
});

test('the session object never contains the token', async () => {
  const { exposed } = await renderSaver(working());
  await submitCode();
  assert.match(text(), /Runner paired/);
  assert.ok(!JSON.stringify(exposed).includes(TOKEN));
});

test('losing the pairing does not take focus from text being written elsewhere', async () => {
  const handlers = working();
  await render(handlers);
  await submitCode();
  const document = dom.window.document;
  const field = document.body.appendChild(document.createElement('textarea'));
  field.focus();
  handlers['GET /v2/status'] = () => json({ error: 'unauthorized' }, 401);
  await click('Refresh');
  assertUnpaired();
  assert.equal(document.activeElement, field);
});

test('the paired panel says what pairing allows', async () => {
  await render(working());
  await submitCode();
  assert.match(text(), /This page can read status and edit members and quests\. It cannot run them\./);
});
