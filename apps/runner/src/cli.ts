import { parseRunnerEnvironment } from './config.js';
import { startLocalApi } from './local-api.js';
import { createPairing } from './pairing.js';
import { startRunner } from './server.js';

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

  const health = await startRunner(parseRunnerEnvironment(process.env));
  const localApi = await startLocalApi({ pairing }).catch(async (error: unknown) => {
    await health.close();
    throw error;
  });

  console.info(`OrbiGuild foundation health: ${health.url}/health`);
  console.info(`Local status API for http://127.0.0.1:5173: ${localApi.url}`);
  console.info('No agents are connected. No tasks can be executed.');
  listening = true;
  printCode();

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void Promise.allSettled([health.close(), localApi.close()]).then((results) => {
      if (results.some((result) => result.status === 'rejected')) process.exitCode = 1;
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

try {
  await start();
} catch {
  console.error('Runner could not start. Check the loopback host and that the health port and 127.0.0.1:4320 are available.');
  process.exitCode = 1;
}
