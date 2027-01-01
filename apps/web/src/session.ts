import { useEffect, useRef, useState } from 'react';
import type { RunnerClient, RunnerFailure, RunnerResult } from './runner-client.js';

// `pairing` numbers each pairing, so a late answer can be told apart from the current one.
type View =
  | { name: 'form' }
  | { name: 'pairing' }
  | { name: 'paired'; pairing: number; checkedAt: Date; expiresAt: string };

export type RunnerSession = ReturnType<typeof useRunnerSession>;

const UNEXPECTED = 'The runner sent an unexpected response. Check that the page and the runner are the same version.';
const EXPLANATIONS: Partial<Record<RunnerFailure, string>> = {
  unreachable: 'The Local Runner could not be reached. Start it, then enter the code from its terminal.',
  pairing_failed: 'That code did not work. Enter the latest code from the runner terminal.',
  unauthorized: 'The session ended. Enter the latest code from the runner terminal to pair again.',
};

export function useRunnerSession(client: RunnerClient) {
  const [view, setView] = useState<View>({ name: 'form' });
  const [message, setMessage] = useState('');
  // The token stays out of state, markup and the returned object, and is lost on reload by design.
  const token = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const pairings = useRef(0);

  useEffect(() => () => pending.current?.abort(), []);

  const expiresAt = view.name === 'paired' ? view.expiresAt : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = setTimeout(() => {
      leave('The session expired. Enter the latest code from the runner terminal to pair again.');
    }, Math.max(0, Date.parse(expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  function leave(explanation: string) {
    token.current = null;
    setView({ name: 'form' });
    setMessage(explanation);
  }

  function leaveAfter(reason: RunnerFailure) {
    leave(EXPLANATIONS[reason] ?? UNEXPECTED);
  }

  async function check(current: string) {
    const result = await client.status(current);
    if (token.current !== current) return;
    if (!result.ok) return leaveAfter(result.reason);
    setView({ name: 'paired', pairing: pairings.current, checkedAt: new Date(), expiresAt: result.value.expiresAt });
    setMessage('');
  }

  async function pair(codeText: string) {
    if (pending.current) return;
    const attempt = new AbortController();
    pending.current = attempt;
    setView({ name: 'pairing' });
    setMessage('Pairing with the runner.');
    const result = await client.pair(codeText, attempt.signal);
    if (attempt.signal.aborted) {
      // The runner may have answered just before the cancel: do not leave that session open.
      if (result.ok) await client.disconnect(result.value.token);
      return;
    }
    pending.current = null;
    if (!result.ok) return leaveAfter(result.reason);
    token.current = result.value.token;
    pairings.current += 1;
    await check(result.value.token);
  }

  function cancel() {
    pending.current?.abort();
    pending.current = null;
    const granted = token.current;
    leave('Pairing was cancelled.');
    if (granted) void client.disconnect(granted);
  }

  async function refresh() {
    if (token.current) await check(token.current);
  }

  async function disconnect() {
    const current = token.current;
    leave('Disconnected.');
    if (!current) return;
    const result = await client.disconnect(current);
    if (!result.ok && result.reason !== 'unauthorized' && !token.current && !pending.current) {
      setMessage('This page disconnected, but the runner could not confirm it. Stop the runner to end the session now; otherwise it expires within 60 minutes.');
    }
  }

  // The answer is returned even when the pairing it used is over, because a save may still have worked.
  async function call<T>(request: (token: string) => Promise<RunnerResult<T>>): Promise<RunnerResult<T>> {
    const current = token.current;
    if (!current) return { ok: false, reason: 'unauthorized' };
    const result = await request(current);
    if (!result.ok && token.current === current
      && (result.reason === 'unauthorized' || result.reason === 'unreachable')) {
      leaveAfter(result.reason);
    }
    return result;
  }

  return {
    view,
    message,
    pairing: view.name === 'paired' ? view.pairing : null,
    pair,
    cancel,
    refresh,
    disconnect,
    call,
  };
}
