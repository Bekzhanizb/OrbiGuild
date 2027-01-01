import assert from 'node:assert/strict';
import { request as httpRequest, type OutgoingHttpHeaders } from 'node:http';
import { connect } from 'node:net';
import { test, type TestContext } from 'node:test';
import { LocalErrorSchema, LocalStatusSchema, PairingGrantSchema } from '@orbiguild/contracts';
import { startLocalApi } from '../src/local-api.js';
import { createPairing } from '../src/pairing.js';
import { startRunner } from '../src/server.js';

const ORIGIN = 'http://127.0.0.1:5173';
const JSON_TYPE = { 'Content-Type': 'application/json' };

type Options = { method?: string; headers?: OutgoingHttpHeaders; body?: string | Buffer; origin?: string | string[] | null };

function send(url: string, options: Options = {}) {
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  const length = options.body === undefined || options.headers?.['Transfer-Encoding'] !== undefined
    ? {} : { 'Content-Length': Buffer.byteLength(options.body) };
  return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
    const req = httpRequest(url, {
      method: options.method ?? 'GET',
      headers: { ...(origin === null ? {} : { Origin: origin }), ...length, ...options.headers },
      timeout: 2000,
    }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }));
      response.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Request timed out.')));
    req.on('error', reject);
    req.end(options.body);
  });
}

function rawRequest(url: string, raw: string) {
  const { hostname, port } = new URL(url);
  return new Promise<string>((resolve, reject) => {
    const socket = connect({ host: hostname, port: Number(port) }, () => socket.end(raw));
    let response = '';
    socket.setTimeout(2000, () => socket.destroy(new Error('Socket timed out.')));
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => { response += chunk; });
    socket.on('end', () => resolve(response));
    socket.on('error', reject);
  });
}

async function setup(t: TestContext) {
  const codes: string[] = [];
  const pairing = createPairing({ onCode: (code) => codes.push(code) });
  const api = await startLocalApi({ pairing, port: 0 });
  t.after(() => api.close());
  const pairBody = (code = codes.at(-1)) => JSON.stringify({ protocolVersion: 1, code });
  const wrongBody = () => pairBody(codes.at(-1) === '0000000000' ? '1111111111' : '0000000000');
  const pair = (body: string | Buffer = pairBody(), options: Options = {}) => send(`${api.url}/v1/pairing`, {
    method: 'POST', body, ...options, headers: { ...JSON_TYPE, ...options.headers },
  });
  const grant = async () => {
    const response = await pair();
    assert.equal(response.status, 201);
    return PairingGrantSchema.parse(JSON.parse(response.body) as unknown);
  };
  return { api, codes, pair, pairBody, wrongBody, grant };
}

type Response = Awaited<ReturnType<typeof send>>;

function assertError(response: Response, status: number, error: string) {
  assert.equal(response.status, status);
  assert.deepEqual(LocalErrorSchema.parse(JSON.parse(response.body) as unknown), { error });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['access-control-allow-credentials'], undefined);
}

function assertGranted(response: Response) {
  assert.equal(response.headers['access-control-allow-origin'], ORIGIN);
  assert.equal(response.headers.vary, 'Origin');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['access-control-allow-credentials'], undefined);
}

function assertNotGranted(response: Response) {
  for (const name of Object.keys(response.headers)) assert.doesNotMatch(name, /^access-control-/);
}

test('preflight, pair, status and disconnect work in order, then status is unauthorized', async (t) => {
  const { api, grant } = await setup(t);
  assert.match(api.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  for (const [path, method] of [['/v1/pairing', 'POST'], ['/v1/status', 'GET'], ['/v1/session', 'DELETE']] as const) {
    const preflight = await send(`${api.url}${path}`, {
      method: 'OPTIONS',
      headers: { 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'authorization,content-type' },
    });
    assert.equal(preflight.status, 204);
    assertGranted(preflight);
    assert.equal(preflight.headers['access-control-allow-methods'], method);
    assert.equal(preflight.headers['access-control-allow-headers'], 'authorization, content-type');
  }
  const { token, expiresAt } = await grant();
  const headers = { Authorization: `Bearer ${token}` };
  const status = await send(`${api.url}/v1/status`, { headers });
  assert.equal(status.status, 200);
  assertGranted(status);
  assert.deepEqual(LocalStatusSchema.parse(JSON.parse(status.body) as unknown), {
    protocolVersion: 1,
    scope: 'status:read',
    expiresAt,
    runner: { stage: 'foundation', state: 'idle', connectedAgents: 0 },
  });
  const disconnect = await send(`${api.url}/v1/session`, { method: 'DELETE', headers });
  assert.equal(disconnect.status, 204);
  assert.equal(disconnect.body, '');
  assertGranted(disconnect);
  assertError(await send(`${api.url}/v1/status`, { headers }), 401, 'unauthorized');
  assertError(await send(`${api.url}/v1/session`, { method: 'DELETE', headers }), 401, 'unauthorized');
});

test('hostile origins receive no grant', async (t) => {
  const { api, codes, pair, wrongBody, grant } = await setup(t);
  const { token } = await grant();
  const headers = { Authorization: `Bearer ${token}` };
  for (const origin of [
    null, 'null', '', 'http://localhost:5173', 'https://127.0.0.1:5173', 'http://127.0.0.1:5174',
    `${ORIGIN}/`, 'https://evil.example', api.url, [ORIGIN, ORIGIN], [ORIGIN, 'https://evil.example'],
  ]) {
    for (const response of [
      await send(`${api.url}/v1/status`, { origin, headers }),
      await send(`${api.url}/v1/status`, { origin, method: 'OPTIONS' }),
      await send(`${api.url}/unknown`, { origin }),
    ]) {
      assertError(response, 403, 'forbidden');
      assertNotGranted(response);
    }
  }
  const issued = codes.length;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assertError(await pair(wrongBody(), { origin: 'https://evil.example' }), 403, 'forbidden');
  }
  assert.equal(codes.length, issued);
  // None of those requests used up an attempt either.
  for (let attempt = 0; attempt < 4; attempt += 1) assertError(await pair(wrongBody()), 401, 'pairing_failed');
  assert.equal(codes.length, issued);
  assertError(await pair(wrongBody()), 401, 'pairing_failed');
  assert.equal(codes.length, issued + 1);
});

test('hostile or duplicate Host is rejected', async (t) => {
  const { api } = await setup(t);
  const { host, port } = new URL(api.url);
  for (const Host of ['evil.example', `evil.example:${port}`, `localhost:${port}`, '127.0.0.1', `127.0.0.1:${Number(port) - 1}`]) {
    const response = await send(`${api.url}/v1/status`, { headers: { Host } });
    assertError(response, 403, 'forbidden');
    assertNotGranted(response);
  }
  for (const hosts of [[host, host], [host, 'evil.example']]) {
    const response = await rawRequest(api.url, `GET /v1/status HTTP/1.1\r\n${hosts.map((value) => `Host: ${value}\r\n`).join('')}Origin: ${ORIGIN}\r\n\r\n`);
    assert.match(response, /^HTTP\/1\.1 403 /);
    assert.doesNotMatch(response, /access-control-/i);
  }
});

test('simple cross-site requests are rejected', async (t) => {
  const { codes, pair, pairBody } = await setup(t);
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain; application/json']) {
    assertError(await pair(pairBody(), { headers: { 'Content-Type': type } }), 400, 'bad_request');
    assertError(await pair(pairBody(), { origin: 'https://evil.example', headers: { 'Content-Type': type } }), 403, 'forbidden');
  }
  assertError(await pair(pairBody(), { headers: { 'Content-Type': [] as string[] } }), 400, 'bad_request');
  assert.equal(codes.length, 1);
});

test('malformed pairing requests fail without using an attempt', async (t) => {
  const { api, codes, pair, pairBody } = await setup(t);
  const padded = (size: number) => pairBody().padEnd(size, ' ');
  for (const body of [
    padded(1025), '', '{', 'null', '[]', pairBody('abcdefghjk'), pairBody('ABCDE'),
    JSON.stringify({ protocolVersion: 2, code: codes[0] }),
    JSON.stringify({ protocolVersion: 1, code: codes[0], extra: true }),
    Buffer.from([0xff, 0xfe]),
  ]) {
    const response = await pair(body);
    assertError(response, 400, 'bad_request');
    assertGranted(response);
  }
  assertError(await pair(pairBody(), { headers: { 'Transfer-Encoding': 'chunked' } }), 400, 'bad_request');
  assertError(await send(`${api.url}/v1/pairing?code=1`, { method: 'POST', headers: JSON_TYPE, body: pairBody() }), 400, 'bad_request');
  const { host } = new URL(api.url);
  const head = `POST /v1/pairing HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${ORIGIN}\r\n`;
  for (const headers of [
    'Content-Type: application/json\r\n',
    `Content-Type: application/json\r\nContent-Type: text/plain\r\nContent-Length: ${pairBody().length}\r\n`,
    `Content-Type: application/json\r\nExpect: 100-continue\r\nContent-Length: ${pairBody().length}\r\n`,
    `Content-Type: application/json\r\nExpect: other\r\nContent-Length: ${pairBody().length}\r\n`,
  ]) {
    const response = await rawRequest(api.url, `${head}${headers}\r\n${headers.includes('Length') ? pairBody() : ''}`);
    assert.match(response, /^HTTP\/1\.1 400 /);
  }
  // A body cut short by the client is not an attempt and does not stop the server.
  await rawRequest(api.url, `${head}Content-Type: application/json\r\nContent-Length: 100\r\n\r\n{`).catch(() => undefined);
  assert.equal(codes.length, 1);
  assert.equal((await pair(padded(1024))).status, 201);
});

test('routes, methods, queries and payloads are checked in order', async (t) => {
  const { api, grant } = await setup(t);
  const { token } = await grant();
  const headers = { Authorization: `Bearer ${token}` };
  for (const path of ['/', '/health', '/v1', '/v1/status/', '/V1/status', '/v1/%73tatus', '/unknown?x=1', '/constructor']) {
    for (const method of ['GET', 'OPTIONS']) {
      const response = await send(`${api.url}${path}`, { method, headers });
      assertError(response, 404, 'not_found');
      assertGranted(response);
    }
  }
  for (const [path, allowed] of [['/v1/pairing', 'POST'], ['/v1/status', 'GET'], ['/v1/session', 'DELETE']] as const) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].filter((value) => value !== allowed)) {
      const response = await send(`${api.url}${path}?x=1`, { method, headers });
      assertError(response, 405, 'method_not_allowed');
      assertGranted(response);
    }
  }
  for (const [path, method] of [['/v1/status', 'GET'], ['/v1/session', 'DELETE'], ['/v1/status', 'OPTIONS']] as const) {
    assertError(await send(`${api.url}${path}?x=1`, { method, headers }), 400, 'bad_request');
    // Node's client drops an empty query, so send that one as raw bytes.
    assert.match(await rawRequest(api.url, `${method} ${path}? HTTP/1.1\r\nHost: ${new URL(api.url).host}\r\nOrigin: ${ORIGIN}\r\n\r\n`), /^HTTP\/1\.1 400 /);
    assertError(await send(`${api.url}${path}`, { method, headers, body: '{}' }), 400, 'bad_request');
    assertError(await send(`${api.url}${path}`, {
      method, body: '{}', headers: { ...headers, 'Transfer-Encoding': 'chunked' },
    }), 400, 'bad_request');
  }
  // Nothing above ended the session.
  assert.equal((await send(`${api.url}/v1/status`, { headers })).status, 200);
});

test('unauthorized responses are readable by the page and carry no credential material', async (t) => {
  const { api, codes, pair, wrongBody, grant } = await setup(t);
  const { token } = await grant();
  const failed = await pair(wrongBody());
  assertError(failed, 401, 'pairing_failed');
  assertGranted(failed);
  assert.equal(failed.body, '{"error":"pairing_failed"}');
  for (const Authorization of [undefined, '', token, 'Bearer', `Basic ${token}`, `Bearer ${token}x`, `Bearer ${'A'.repeat(43)}`]) {
    const response = await send(`${api.url}/v1/status`, { headers: Authorization === undefined ? {} : { Authorization } });
    assertError(response, 401, 'unauthorized');
    assertGranted(response);
    const everything = JSON.stringify(response);
    for (const secret of [token, ...codes]) assert.ok(!everything.includes(secret));
  }
  const { host } = new URL(api.url);
  const duplicate = await rawRequest(api.url, `GET /v1/status HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${ORIGIN}\r\nAuthorization: Bearer ${token}\r\nAuthorization: Bearer x\r\n\r\n`);
  assert.match(duplicate, /^HTTP\/1\.1 400 /);
});

test('malformed HTTP, oversized headers, upgrades and CONNECT fail safely', async (t) => {
  const { api, grant } = await setup(t);
  const { host } = new URL(api.url);
  for (const raw of [
    'NOT HTTP\r\n\r\n',
    `GET /v1/status HTTP/1.1\r\nHost: ${host}\r\nX-Large: ${'a'.repeat(9000)}\r\n\r\n`,
    `GET /v1/status HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${ORIGIN}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
    `CONNECT ${host} HTTP/1.1\r\nHost: ${host}\r\n\r\n`,
  ]) {
    const response = await rawRequest(api.url, raw);
    assert.match(response, /^HTTP\/1\.1 400 /);
    assert.match(response, /Cache-Control: no-store/);
    assert.doesNotMatch(response, /access-control-/i);
  }
  await grant();
});

test('health still rejects the allowed page origin', async (t) => {
  const runner = await startRunner({ port: 0 });
  t.after(() => runner.close());
  const response = await send(`${runner.url}/health`);
  assertError(response, 403, 'forbidden');
  assertNotGranted(response);
});

test('an occupied port is refused', async (t) => {
  const { api } = await setup(t);
  const pairing = createPairing({ onCode: () => undefined });
  await assert.rejects(startLocalApi({ pairing, port: Number(new URL(api.url).port) }), { code: 'EADDRINUSE' });
});
