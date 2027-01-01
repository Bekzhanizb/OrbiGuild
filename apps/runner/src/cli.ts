import { homedir } from 'node:os';
import { join } from 'node:path';
import { openStorage, StorageError, type Storage, type StorageErrorCode } from '@orbiguild/storage';
import { parseRunnerEnvironment } from './config.js';
import { resolveDataDirectory, StartupError } from './data-dir.js';
import { startLocalApi } from './local-api.js';
import { createPairing } from './pairing.js';
import { startRunner } from './server.js';

const STORAGE_REASONS: Partial<Record<StorageErrorCode, string>> = {
  unreadable: 'The guild database could not be read. It may be damaged, in use or not accessible.',
  foreign_file: 'This file is a database that OrbiGuild did not create.',
  newer_version: 'The guild database was made by a newer version of OrbiGuild.',
  migration_failed: 'The guild database could not be updated. Your existing records were not changed.',
};

function openGuild(directory: string): Storage {
  try {
    return openStorage(directory);
  } catch (error) {
    const reason = error instanceof StorageError ? STORAGE_REASONS[error.code] : undefined;
    throw new StartupError(`${reason ?? 'The guild database could not be opened.'} File: ${join(directory, 'guild.db')}`);
  }
}

async function listen(config: Parameters<typeof startRunner>[0], options: Parameters<typeof startLocalApi>[0]) {
  const health = await startRunner(config);
  const localApi = await startLocalApi(options).catch(async (error: unknown) => {
    await health.close();
    throw error;
  });
  return { health, localApi };
}

async function start() {
  // Hold the code back until this process owns the port that will receive it.
  let listening = false;
  let latestCode = '';
  const printCode = () => console.info(`Pairing code: ${latestCode.slice(0, 5)}-${latestCode.slice(5)}`);
  const pairing = createPairing({
    onCode: (code) => {
      latestCode = code;
      if (listening) printCode();
    },
  });

  const config = parseRunnerEnvironment(process.env);
  const directory = resolveDataDirectory(process.platform, process.env, homedir());
  // Opened before any port and closed after both, so no request meets a closed database.
  const storage = openGuild(directory);
  const { health, localApi } = await listen(config, { pairing, storage }).catch((error: unknown) => {
    storage.close();
    throw error;
  });

  console.info(`OrbiGuild foundation health: ${health.url}/health`);
  console.info(`Local API for http://127.0.0.1:5173: ${localApi.url}`);
  console.info('No agents are connected. No tasks can be executed.');
  console.info(`Data folder: ${directory}`);
  console.info('Pairing lets the page read status and edit members and quests.');
  listening = true;
  printCode();

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void Promise.allSettled([health.close(), localApi.close()]).then((results) => {
      if (results.some((result) => result.status === 'rejected')) process.exitCode = 1;
      storage.close();
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

try {
  await start();
} catch (error) {
  console.error(`Runner could not start. ${error instanceof StartupError
    ? error.message
    : 'Check the loopback host and that the health port and 127.0.0.1:4320 are available.'}`);
  process.exitCode = 1;
}
