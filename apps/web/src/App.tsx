import { createFoundationStatus, describeFoundationStatus } from '@orbiguild/core';
import { GuildHall } from './GuildHall.js';

const statusLabel = describeFoundationStatus(createFoundationStatus());
const stateStart = statusLabel.indexOf('/ ') + 1;

export function App() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <a className="wordmark" href="/" aria-label="OrbiGuild home">OrbiGuild</a>
        <span className="stage">Stage 01</span>
      </header>
      <GuildHall />
      <main id="main" tabIndex={-1}>
        <div className="status">
          {/* Same text; the span only lets the line break after the slash. */}
          <h1>
            {statusLabel.slice(0, stateStart)}{' '}
            <span>{statusLabel.slice(stateStart).trimStart()}</span>
          </h1>
          <p className="lead">
            Your guild hall is empty. No members have joined and no quests are running.
          </p>
          <p>
            Creating guild members (AI agents) and posting quests (tasks) are planned
            for later stages.
          </p>
          <a className="project-link" href="https://github.com/Bekzhanizb/OrbiGuild">
            Read the project documentation <span aria-hidden="true">↗</span>
          </a>
        </div>
        <section className="notice" aria-labelledby="connection-heading">
          <h2 id="connection-heading">Not connected to a runner</h2>
          <p>
            This web page cannot connect to the Local Runner yet. The runner is a
            separate program with its own health check.
          </p>
          <p>No account, API key or database setup is needed.</p>
        </section>
      </main>
      <footer>OrbiGuild · Open source · Local execution planned</footer>
    </>
  );
}
