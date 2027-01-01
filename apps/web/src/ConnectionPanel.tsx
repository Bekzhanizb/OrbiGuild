import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { RunnerClient, RunnerFailure } from './runner-client.js';

type View =
  | { name: 'form' }
  | { name: 'pairing' }
  | { name: 'paired'; checkedAt: Date; expiresAt: string };

const EXPLANATIONS: Record<RunnerFailure, string> = {
  unreachable: 'The Local Runner could not be reached. Start it, then enter the code from its terminal.',
  pairing_failed: 'That code did not work. Enter the latest code from the runner terminal.',
  unauthorized: 'The session ended. Enter the latest code from the runner terminal to pair again.',
  invalid_response: 'The runner sent an unexpected response. Check that the page and the runner are the same version.',
};

export function ConnectionPanel({ client }: { client: RunnerClient }) {
  const [view, setView] = useState<View>({ name: 'form' });
  const [message, setMessage] = useState('');
  // The token stays out of state and markup, and is lost on reload by design.
  const token = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const code = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shownView = useRef(view.name);

  useEffect(() => () => pending.current?.abort(), []);

  // The control that was used disappears with its view, so move focus to the new heading.
  useEffect(() => {
    if (shownView.current !== view.name && view.name !== 'pairing') heading.current?.focus();
    shownView.current = view.name;
  }, [view.name]);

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

  async function check(current: string) {
    const result = await client.status(current);
    if (token.current !== current) return;
    if (!result.ok) return leave(EXPLANATIONS[result.reason]);
    setView({ name: 'paired', checkedAt: new Date(), expiresAt: result.value.expiresAt });
    setMessage('');
  }

  async function pair(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    const attempt = new AbortController();
    pending.current = attempt;
    setView({ name: 'pairing' });
    setMessage('Pairing with the runner.');
    const result = await client.pair(code.current?.value ?? '', attempt.signal);
    if (attempt.signal.aborted) {
      // The runner may have answered just before the cancel: do not leave that session open.
      if (result.ok) await client.disconnect(result.value.token);
      return;
    }
    pending.current = null;
    if (!result.ok) return leave(EXPLANATIONS[result.reason]);
    token.current = result.value.token;
    await check(result.value.token);
  }

  function cancel() {
    pending.current?.abort();
    pending.current = null;
    const granted = token.current;
    leave('Pairing was cancelled.');
    if (granted) void client.disconnect(granted);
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

  return (
    <section className="notice" aria-labelledby="connection-heading">
      <h2 id="connection-heading" ref={heading} tabIndex={-1}>
        {view.name === 'paired' ? 'Runner paired' : 'Not connected to a runner'}
      </h2>
      {view.name === 'paired' ? (
        <>
          <p>This page can read the runner status only. It cannot run tasks or open files.</p>
          <p>Last checked at {view.checkedAt.toLocaleTimeString('en-GB')}.</p>
          <div className="actions">
            <button type="button" onClick={() => { if (token.current) void check(token.current); }}>Refresh</button>
            <button type="button" className="secondary" onClick={() => void disconnect()}>Disconnect</button>
          </div>
        </>
      ) : (
        <form onSubmit={(event) => void pair(event)}>
          <p>Start the Local Runner and enter the code shown in its terminal.</p>
          <label htmlFor="pairing-code">Pairing code</label>
          <input
            id="pairing-code"
            ref={code}
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXXX-XXXXX"
            readOnly={view.name === 'pairing'}
            required
          />
          <div className="actions">
            {view.name === 'pairing'
              ? <button key="cancel" type="button" className="secondary" onClick={cancel}>Cancel</button>
              : <button key="pair" type="submit">Pair</button>}
          </div>
        </form>
      )}
      <p className="message" aria-live="polite">{message}</p>
      <p>No account, API key or database setup is needed.</p>
    </section>
  );
}
