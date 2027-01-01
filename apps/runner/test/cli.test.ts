import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GuildSchema, MemberSchema, PairingGrantSchema, QuestSchema } from '@orbiguild/contracts';
import { JSON_TYPE, send } from './local-api-harness.js';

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

function dataFolder() {
  return mkdtempSync(join(tmpdir(), 'orbiguild-cli-'));
}

// Every runner gets a data folder from the test, so none can open the user's database.
function spawnRunner(directory: string, environment: Record<string, string> = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of Object.keys(env)) {
    // NODE_TEST_CONTEXT would make the child report as a nested test run.
    if (name === 'NODE_TEST_CONTEXT' || name.startsWith('ORBIGUILD_')) delete env[name];
  }
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...env, ORBIGUILD_DATA_DIR: directory, ...environment },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 20_000,
    killSignal: 'SIGKILL',
  });
  const runner = {
    output: '',
    closed: once(child, 'close') as Promise<[number | null]>,
    stop: async () => {
      child.kill('SIGKILL');
      await runner.closed;
    },
    pairingCode: () => new Promise<string>((resolve, reject) => {
      const check = () => {
        const code = /Pairing code: (\w{5})-(\w{5})/.exec(runner.output);
        if (code) resolve(`${code[1]}${code[2]}`);
      };
      child.stdout.on('data', check);
      child.once('close', () => reject(new Error(`The runner stopped before printing a code.\n${runner.output}`)));
      check();
    }),
  };
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => { runner.output += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { runner.output += chunk; });
  return runner;
}

async function expectRefusal(t: TestContext, directory: string, environment?: Record<string, string>) {
  const runner = spawnRunner(directory, environment);
  t.after(() => runner.stop());
  const [code] = await runner.closed;
  assert.equal(code, 1, runner.output);
  assert.match(runner.output, /Runner could not start/);
  // A process that owns 4320 must never be offered a code to collect.
  assert.doesNotMatch(runner.output, /Pairing code/);
  return runner.output;
}

async function runConflict(t: TestContext, healthPort: number, environment: Record<string, string> = {}) {
  const blocker = await requireFree(LOCAL_API_PORT);
  t.after(() => blocker.close());
  const directory = dataFolder();
  await expectRefusal(t, directory, environment);
  await (await occupy(healthPort)).close();
  // Fails on Windows if the database were still open.
  rmSync(directory, { recursive: true });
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

test('an unreadable database stops the CLI with a reason, no code and both ports free', async (t) => {
  for (const port of [HEALTH_PORT, LOCAL_API_PORT]) await (await requireFree(port)).close();
  const directory = dataFolder();
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'guild.db');
  writeFileSync(path, 'not a database');
  const output = await expectRefusal(t, directory);
  assert.match(output, /could not be read/);
  assert.ok(output.includes(path), output);
  assert.doesNotMatch(output, /SQLITE|StorageError|\n\s+at /);
  assert.equal(readFileSync(path, 'utf8'), 'not a database');
  for (const port of [HEALTH_PORT, LOCAL_API_PORT]) await (await occupy(port)).close();
});

test('a relative data folder stops the CLI and names the setting', async (t) => {
  const output = await expectRefusal(t, 'relative-folder');
  assert.match(output, /ORBIGUILD_DATA_DIR must be an absolute path/);
});

test('a member and a quest survive a runner restart', async (t) => {
  for (const port of [HEALTH_PORT, LOCAL_API_PORT]) await (await requireFree(port)).close();
  const directory = dataFolder();
  const runners: ReturnType<typeof spawnRunner>[] = [];
  t.after(async () => {
    for (const runner of runners) await runner.stop();
    rmSync(directory, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${LOCAL_API_PORT}/v2`;
  const startAndPair = async () => {
    const runner = spawnRunner(directory);
    runners.push(runner);
    const code = await runner.pairingCode();
    const response = await send(`${url}/pairing`, {
      method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ protocolVersion: 2, code }),
    });
    const { token } = PairingGrantSchema.parse(JSON.parse(response.body) as unknown);
    return { runner, headers: { ...JSON_TYPE, Authorization: `Bearer ${token}` } };
  };

  const first = await startAndPair();
  const lines = first.runner.output.split(/\r?\n/);
  const folderLine = lines.indexOf(`Data folder: ${directory}`);
  assert.ok(folderLine >= 0, first.runner.output);
  assert.equal(lines[folderLine + 1], 'Pairing lets the page read status and edit members and quests.');
  assert.match(lines[folderLine + 2] ?? '', /^Pairing code: /);
  const memberId = '0b0e7c1e-5d0c-4f0e-9a51-1f6f2f0d7a10';
  const savedMember = await send(`${url}/members/${memberId}`, {
    method: 'PUT', headers: first.headers, body: JSON.stringify({ name: 'Ada', class: 'smith', instructions: '' }),
  });
  const savedQuest = await send(`${url}/quests/5f2c8a52-4b7e-4a53-8a0e-7f4f0a6c9b21`, {
    method: 'PUT', headers: first.headers, body: JSON.stringify({ title: 'Gate', goal: 'Repair it.', assigneeId: memberId }),
  });
  const member = MemberSchema.parse(JSON.parse(savedMember.body) as unknown);
  const quest = QuestSchema.parse(JSON.parse(savedQuest.body) as unknown);
  await first.runner.stop();
  // Nothing the page wrote is printed.
  assert.doesNotMatch(first.runner.output, /Ada|Gate|Repair/);

  const second = await startAndPair();
  const guild = await send(`${url}/guild`, { headers: { Authorization: second.headers.Authorization } });
  assert.deepEqual(GuildSchema.parse(JSON.parse(guild.body) as unknown), { protocolVersion: 2, members: [member], quests: [quest] });
});
