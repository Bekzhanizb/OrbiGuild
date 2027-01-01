import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const HEALTH_PORT = 4319;
const LOCAL_API_PORT = 4320;

async function occupy(port: number) {
  const server = createServer((socket) => socket.destroy());
  server.listen({ host: '127.0.0.1', port });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    port: address.port,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }),
  };
}

async function requireFree(port: number) {
  try {
    return await occupy(port);
  } catch (error) {
    throw new Error(`This test needs 127.0.0.1:${port}, but another process is using it. Stop that process (for example a running "npm run dev") and run the test again.`, { cause: error });
  }
}

async function runConflict(t: TestContext, healthPort: number, environment: Record<string, string> = {}) {
  const blocker = await requireFree(LOCAL_API_PORT);
  t.after(() => blocker.close());
  const env: NodeJS.ProcessEnv = { ...process.env, ...environment };
  for (const name of Object.keys(env)) {
    // NODE_TEST_CONTEXT would make the child report as a nested test run.
    if (name === 'NODE_TEST_CONTEXT' || (name.startsWith('ORBIGUILD_') && !(name in environment))) delete env[name];
  }
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 20_000,
    killSignal: 'SIGKILL',
  });
  t.after(() => { child.kill('SIGKILL'); });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => { output += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { output += chunk; });
  const [code] = await once(child, 'close') as [number | null];
  assert.equal(code, 1, output);
  assert.match(output, /Runner could not start/);
  // A process that owns 4320 must never be offered a code to collect.
  assert.doesNotMatch(output, /Pairing code/);
  await (await occupy(healthPort)).close();
}

test('with 4320 occupied the CLI exits 1 and releases the default health port', async (t) => {
  await (await requireFree(HEALTH_PORT)).close();
  await runConflict(t, HEALTH_PORT);
});

test('with 4320 occupied the CLI exits 1 and releases a configured health port', async (t) => {
  const probe = await occupy(0);
  await probe.close();
  await runConflict(t, probe.port, { ORBIGUILD_RUNNER_PORT: String(probe.port) });
});
