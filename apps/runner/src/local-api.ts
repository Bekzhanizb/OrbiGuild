import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  LocalErrorSchema,
  LocalStatusSchema,
  PairingRequestSchema,
  type LocalError,
} from '@orbiguild/contracts';
import { createFoundationStatus } from '@orbiguild/core';
import type { Storage } from '@orbiguild/storage';
import { RunnerConfigSchema } from './config.js';
import { findDefinitionRoute } from './definitions-api.js';
import type { createPairing } from './pairing.js';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4320;
const ALLOWED_ORIGIN = 'http://127.0.0.1:5173';
const MAX_PAIRING_BYTES = 1024;
// A valid 4000-character text can take about 24 KB when its characters are escaped.
const MAX_RECORD_BYTES = 32_768;

const ROUTES = new Map<string, readonly string[]>([
  ['/v2/pairing', ['POST']],
  ['/v2/status', ['GET']],
  ['/v2/session', ['DELETE']],
]);

function send(response: ServerResponse, status: number, headers: Record<string, string>, value?: unknown) {
  const body = value === undefined ? undefined : JSON.stringify(value);
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Connection: 'close',
    ...headers,
    ...(body === undefined ? {} : {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(body)),
    }),
  });
  response.end(body);
}

// Node joins or drops repeated headers, so count them in the raw list.
function countHeader(request: IncomingMessage, name: string) {
  return request.rawHeaders.filter((header, index) => index % 2 === 0 && header.toLowerCase() === name).length;
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  // Node's parser never yields more than the already validated Content-Length.
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    return undefined;
  }
}

export async function startLocalApi(options: {
  pairing: ReturnType<typeof createPairing>;
  storage: Storage;
  port?: number;
}): Promise<{ url: string; close(): Promise<void> }> {
  const { pairing, storage } = options;
  const { port } = RunnerConfigSchema.parse({ host: HOST, port: options.port ?? DEFAULT_PORT });
  let authority = '';

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const granted: Record<string, string> = {};
    const fail = (status: number, error: LocalError['error'], headers: Record<string, string> = {}) =>
      send(response, status, { ...granted, ...headers }, LocalErrorSchema.parse({ error }));

    if (request.socket.remoteAddress !== HOST
      || countHeader(request, 'host') !== 1 || request.headers.host !== authority
      || countHeader(request, 'origin') !== 1 || request.headers.origin !== ALLOWED_ORIGIN) {
      return fail(403, 'forbidden');
    }
    granted['Access-Control-Allow-Origin'] = ALLOWED_ORIGIN;
    granted.Vary = 'Origin';

    const [path = '', ...query] = (request.url ?? '').split('?');
    const definitions = findDefinitionRoute(storage, path);
    const methods = definitions?.methods ?? ROUTES.get(path);
    if (!methods) return fail(404, 'not_found');
    if (request.method !== 'OPTIONS' && !methods.includes(request.method ?? '')) {
      return fail(405, 'method_not_allowed', { Allow: [...methods, 'OPTIONS'].join(', ') });
    }

    const length = request.headers['content-length'];
    if (query.length > 0 || request.headers['transfer-encoding'] !== undefined
      || request.headers.expect !== undefined || countHeader(request, 'authorization') > 1) {
      return fail(400, 'bad_request');
    }

    let payload: unknown;
    if (request.method === 'POST' || request.method === 'PUT') {
      const limit = request.method === 'POST' ? MAX_PAIRING_BYTES : MAX_RECORD_BYTES;
      if (countHeader(request, 'content-type') !== 1
        || request.headers['content-type']?.toLowerCase() !== 'application/json'
        || length === undefined || !/^\d+$/.test(length) || Number(length) > limit) {
        return fail(400, 'bad_request');
      }
      payload = await readJson(request);
    } else if (length !== undefined && length !== '0') {
      return fail(400, 'bad_request');
    }

    if (request.method === 'POST') {
      const body = PairingRequestSchema.safeParse(payload);
      if (!body.success) return fail(400, 'bad_request');
      const grant = pairing.pair(body.data.code);
      return grant ? send(response, 201, granted, grant) : fail(401, 'pairing_failed');
    }

    if (request.method === 'OPTIONS') {
      return send(response, 204, {
        ...granted,
        'Access-Control-Allow-Methods': methods.join(', '),
        'Access-Control-Allow-Headers': 'authorization, content-type',
      });
    }

    const operation = definitions?.prepare(request.method, payload);
    if (operation === null) return fail(400, 'bad_request');

    // Checked after the whole body has arrived, with nothing asynchronous before the
    // write, so a session that ended meanwhile cannot change anything.
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? '')?.[1];
    const session = token === undefined ? null : pairing.authorize(token);
    if (token === undefined || !session) return fail(401, 'unauthorized');
    if (operation) {
      const { status, value } = operation();
      return send(response, status, granted, value);
    }
    if (request.method === 'DELETE') {
      return pairing.revoke(token) ? send(response, 204, granted) : fail(401, 'unauthorized');
    }
    return send(response, 200, granted, LocalStatusSchema.parse({
      protocolVersion: 2,
      scopes: ['status:read', 'definitions:write'],
      expiresAt: session.expiresAt,
      runner: createFoundationStatus(),
    }));
  };

  // A rejected handler means an aborted body or an internal fault: drop the
  // connection without details, and never let it stop the runner.
  const listener = (request: IncomingMessage, response: ServerResponse) => {
    handle(request, response).catch(() => { response.destroy(); });
  };
  const server = createServer({
    maxHeaderSize: 8192,
    headersTimeout: 2000,
    requestTimeout: 5000,
    connectionsCheckingInterval: 1000,
  }, listener);
  server.on('checkContinue', listener);
  server.on('checkExpectation', listener);

  const errorBody = JSON.stringify(LocalErrorSchema.parse({ error: 'bad_request' }));
  const badRequest = `HTTP/1.1 400 Bad Request\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(errorBody)}\r\n\r\n${errorBody}`;
  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end(badRequest);
    else socket.destroy();
  });
  server.on('connect', (_request, socket) => socket.end(badRequest));
  server.on('upgrade', (_request, socket) => socket.end(badRequest));

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host: HOST, port }, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a loopback TCP address.');
  authority = `${HOST}:${address.port}`;

  return {
    url: `http://${authority}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
