import { useEffect, useRef, type FormEvent } from 'react';
import type { RunnerSession } from './session.js';

export function ConnectionPanel({ session }: { session: RunnerSession }) {
  const { view, message } = session;
  const code = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shownView = useRef(view.name);

  // The control that was used disappears with its view, so move focus to the new heading.
  // Focus that is still somewhere else on the page stays there: the user may be writing.
  useEffect(() => {
    if (shownView.current !== view.name && view.name !== 'pairing') {
      const focused = heading.current?.ownerDocument.activeElement;
      if (!focused || focused.tagName === 'BODY' || panel.current?.contains(focused)) heading.current?.focus();
    }
    shownView.current = view.name;
  }, [view.name]);

  function submit(event: FormEvent) {
    event.preventDefault();
    void session.pair(code.current?.value ?? '');
  }

  return (
    <section className="notice" aria-labelledby="connection-heading" ref={panel}>
      <h2 id="connection-heading" ref={heading} tabIndex={-1}>
        {view.name === 'paired' ? 'Runner paired' : 'Not connected to a runner'}
      </h2>
      {view.name === 'paired' ? (
        <>
          <p>This page can read status and edit members and quests. It cannot run them.</p>
          <p>Last checked at {view.checkedAt.toLocaleTimeString('en-GB')}.</p>
          <div className="actions">
            <button type="button" onClick={() => void session.refresh()}>Refresh</button>
            <button type="button" className="secondary" onClick={() => void session.disconnect()}>Disconnect</button>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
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
              ? <button key="cancel" type="button" className="secondary" onClick={session.cancel}>Cancel</button>
              : <button key="pair" type="submit">Pair</button>}
          </div>
        </form>
      )}
      <p className="message" aria-live="polite">{message}</p>
      <p>No account, API key or database setup is needed.</p>
    </section>
  );
}
