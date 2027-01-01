import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { createRunnerClient } from '../src/runner-client.js';

const TOKEN = 'T'.repeat(43);
const CODE = 'ABCDEFGHJK';
const inOneHour = () => new Date(Date.now() + 3_600_000).toISOString();
const grant = (expiresAt = inOneHour()) => ({ protocolVersion: 1, token: TOKEN, scope: 'status:read', expiresAt });
const status = () => ({
  protocolVersion: 1,
  scope: 'status:read',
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
  const { calls, fetchImpl } = stubFetch({ 'POST /v1/pairing': () => json(grant(), 201) });
  const result = await createRunnerClient(fetchImpl).pair(' abcde-fghjk ');
  assert.ok(result.ok);
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { protocolVersion: 1, code: CODE });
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
  const read = (handler: Handler) => createRunnerClient(stubFetch({ 'GET /v1/status': handler }).fetchImpl).status(TOKEN);
  assert.ok((await read(() => json(status()))).ok);
  const invalid = { ok: false, reason: 'invalid_response' };
  assert.deepEqual(await read(() => json({ ...status(), extra: true })), invalid);
  assert.deepEqual(await read(() => new Response('<html>')), invalid);
  assert.deepEqual(await read(() => json({ error: 'forbidden' }, 403)), invalid);
  assert.deepEqual(await read(() => json({ error: 'made_up' }, 401)), invalid);
  assert.deepEqual(await read(() => json({ error: 'unauthorized' }, 401)), { ok: false, reason: 'unauthorized' });
  assert.deepEqual(await read(() => { throw new TypeError('Failed to fetch'); }), { ok: false, reason: 'unreachable' });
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
  'POST /v1/pairing': () => json(grant(), 201),
  'GET /v1/status': () => json(status()),
  'DELETE /v1/session': empty,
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
  await render({ 'POST /v1/pairing': () => json({ error: 'pairing_failed' }, 401) });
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
    handlers['GET /v1/status'] = failure;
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
    'POST /v1/pairing': () => json(grant(expiresAt), 201),
    'GET /v1/status': () => json({ ...status(), expiresAt }),
  });
  await submitCode();
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
  assertUnpaired();
  assert.match(announced(), /expired/);
});

test('cancel aborts a pending request and returns to the form', async () => {
  const { calls } = await render({
    'POST /v1/pairing': (init) => new Promise((_resolve, reject) => {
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
    'POST /v1/pairing': () => new Promise((resolve) => { answer = resolve; }),
  });
  await submitCode();
  await click('Cancel');
  await act(async () => { answer(json(grant(), 201)); });
  assertUnpaired();
  assert.equal(calls.at(-1)?.route, 'DELETE /v1/session');
});

test('disconnect returns to the form even if the runner is unreachable', async () => {
  const handlers = working();
  const { calls } = await render(handlers);
  await submitCode();
  await click('Disconnect');
  assertUnpaired();
  assert.equal(calls.at(-1)?.route, 'DELETE /v1/session');
  assert.match(announced(), /Disconnected/);

  await submitCode();
  delete handlers['DELETE /v1/session'];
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
