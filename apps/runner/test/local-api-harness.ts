import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request as httpRequest, type OutgoingHttpHeaders } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { LocalErrorSchema, PairingGrantSchema } from '@orbiguild/contracts';
import { openStorage, type Storage } from '@orbiguild/storage';
import { startLocalApi } from '../src/local-api.js';
import { createPairing } from '../src/pairing.js';

export const ORIGIN = 'http://127.0.0.1:5173';
export const JSON_TYPE = { 'Content-Type': 'application/json' };

export type Options = { method?: string; headers?: OutgoingHttpHeaders; body?: string | Buffer; origin?: string | string[] | null };

export function send(url: string, options: Options = {}) {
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

export function rawRequest(url: string, raw: string) {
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

export async function setup(t: TestContext, wrap: (storage: Storage) => Storage = (storage) => storage) {
  const directory = mkdtempSync(join(tmpdir(), 'orbiguild-runner-'));
  const storage = openStorage(directory);
  const codes: string[] = [];
  const pairing = createPairing({ onCode: (code) => codes.push(code) });
  const api = await startLocalApi({ pairing, storage: wrap(storage), port: 0 });
  t.after(async () => {
    await api.close();
    // Windows cannot delete an open database.
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const pairBody = (code = codes.at(-1)) => JSON.stringify({ protocolVersion: 2, code });
  const wrongBody = () => pairBody(codes.at(-1) === '0000000000' ? '1111111111' : '0000000000');
  const pair = (body: string | Buffer = pairBody(), options: Options = {}) => send(`${api.url}/v2/pairing`, {
    method: 'POST', body, ...options, headers: { ...JSON_TYPE, ...options.headers },
  });
  const grant = async () => {
    const response = await pair();
    assert.equal(response.status, 201);
    return PairingGrantSchema.parse(JSON.parse(response.body) as unknown);
  };
  return { api, storage, codes, pair, pairBody, wrongBody, grant };
}

export type Response = Awaited<ReturnType<typeof send>>;

export function assertError(response: Response, status: number, error: string) {
  assert.equal(response.status, status);
  assert.deepEqual(LocalErrorSchema.parse(JSON.parse(response.body) as unknown), { error });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['access-control-allow-credentials'], undefined);
}

export function assertGranted(response: Response) {
  assert.equal(response.headers['access-control-allow-origin'], ORIGIN);
  assert.equal(response.headers.vary, 'Origin');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['access-control-allow-credentials'], undefined);
}

export function assertNotGranted(response: Response) {
  for (const name of Object.keys(response.headers)) assert.doesNotMatch(name, /^access-control-/);
}
