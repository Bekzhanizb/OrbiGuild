import { createFoundationStatus, describeFoundationStatus } from '@orbiguild/core';
import { ConnectionPanel } from './ConnectionPanel.js';
import { GuildHall } from './GuildHall.js';
import { createRunnerClient, type RunnerClient } from './runner-client.js';
import { useRunnerSession } from './session.js';

const statusLabel = describeFoundationStatus(createFoundationStatus());
const stateStart = statusLabel.indexOf('/ ') + 1;
const localRunner = createRunnerClient();

export function App({ client = localRunner }: { client?: RunnerClient }) {
  const session = useRunnerSession(client);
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
        <ConnectionPanel session={session} />
      </main>
      <footer>OrbiGuild · Open source · Local execution planned</footer>
    </>
  );
}
