import { createFoundationStatus, describeFoundationStatus } from '@orbiguild/core';
import { ConnectionPanel } from './ConnectionPanel.js';
import { GuildHall } from './GuildHall.js';
import { GuildRecords, useGuildRecords } from './GuildRecords.js';
import { createRunnerClient, type RunnerClient } from './runner-client.js';
import { useRunnerSession } from './session.js';

const statusLabel = describeFoundationStatus(createFoundationStatus());
const stateStart = statusLabel.indexOf('/ ') + 1;
const localRunner = createRunnerClient();
const count = (items: unknown[], name: string) => `${items.length} ${name}${items.length === 1 ? '' : 's'}`;

export function App({ client = localRunner }: { client?: RunnerClient }) {
  const session = useRunnerSession(client);
  const records = useGuildRecords(client, session);
  const { guild } = records;
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <a className="wordmark" href="/" aria-label="OrbiGuild home">OrbiGuild</a>
        <span className="stage">Stage 02</span>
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
            Your guild hall is quiet. No agents are connected and no quests are running.
            {guild && ` ${count(guild.members, 'member')} and ${count(guild.quests, 'quest')} are saved.`}
          </p>
          <p>
            Describe the guild members (AI agents) you want and write down quests (tasks).
            Connecting agents and running quests are planned for later stages.
          </p>
          <a className="project-link" href="https://github.com/Bekzhanizb/OrbiGuild">
            Read the project documentation <span aria-hidden="true">↗</span>
          </a>
        </div>
        <ConnectionPanel session={session} />
        <GuildRecords records={records} />
      </main>
      <footer>OrbiGuild · Open source · Local execution planned</footer>
    </>
  );
}
