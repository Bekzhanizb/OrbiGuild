import { useEffect, useRef, useState } from 'react';
import type { Member, MemberInput, Quest, QuestInput } from '@orbiguild/contracts';
import { MemberRoster } from './MemberRoster.js';
import { QuestBoard } from './QuestBoard.js';
import type { RunnerClient, RunnerFailure, RunnerResult } from './runner-client.js';
import type { RunnerSession } from './session.js';

type Guild = { members: Member[]; quests: Quest[] };
export type GuildRecordsState = ReturnType<typeof useGuildRecords>;

const put = <T extends { id: string }>(list: T[], saved: T) =>
  list.some((item) => item.id === saved.id)
    ? list.map((item) => item.id === saved.id ? saved : item)
    : [...list, saved];

/** Keeps the saved records of the current pairing. They are dropped when it ends. */
export function useGuildRecords(client: RunnerClient, session: RunnerSession) {
  const { pairing, call } = session;
  const [loaded, setLoaded] = useState<(Guild & { pairing: number }) | null>(null);
  const [problem, setProblem] = useState<RunnerFailure | null>(null);
  const current = useRef(pairing);
  const loads = useRef(0);
  const writes = useRef(0);

  useEffect(() => {
    current.current = pairing;
    setLoaded(null);
    void load();
  }, [pairing]);

  async function load() {
    const started = current.current;
    const attempt = loads.current += 1;
    setProblem(null);
    if (started === null) return;
    for (;;) {
      const writesBefore = writes.current;
      const result = await call((token) => client.guild(token));
      if (loads.current !== attempt || current.current !== started) return;
      if (!result.ok) return setProblem(result.reason);
      // A list read while a save finished may be older than that save, so read it again.
      if (writes.current === writesBefore) {
        return setLoaded({ pairing: started, members: result.value.members, quests: result.value.quests });
      }
    }
  }

  async function write<T>(
    request: (token: string) => Promise<RunnerResult<T>>,
    apply: (guild: Guild, value: T) => Guild,
  ): Promise<RunnerResult<T>> {
    const started = current.current;
    const result = await call(request);
    writes.current += 1;
    if (result.ok) {
      setLoaded((guild) => guild && guild.pairing === started ? { ...apply(guild, result.value), pairing: started } : guild);
      // The page paired again in the meantime: its list may not include this change.
      if (current.current !== started) void load();
    } else if (result.reason === 'unknown_member' || result.reason === 'limit_reached') {
      void load();
    }
    return result;
  }

  // Compared here as well, so records vanish in the same render as the pairing.
  const guild: Guild | null = loaded?.pairing === pairing ? loaded : null;

  return {
    pairing,
    guild,
    problem,
    reload: () => void load(),
    saveMember: (id: string, input: MemberInput) => write(
      (token) => client.saveMember(token, id, input),
      (now, saved) => ({ ...now, members: put(now.members, saved) }),
    ),
    deleteMember: (id: string) => write((token) => client.deleteMember(token, id), (now) => ({
      members: now.members.filter((member) => member.id !== id),
      quests: now.quests.map((quest) => quest.assigneeId === id ? { ...quest, assigneeId: null } : quest),
    })),
    saveQuest: (id: string, input: QuestInput) => write(
      (token) => client.saveQuest(token, id, input),
      (now, saved) => ({ ...now, quests: put(now.quests, saved) }),
    ),
    deleteQuest: (id: string) => write(
      (token) => client.deleteQuest(token, id),
      (now) => ({ ...now, quests: now.quests.filter((quest) => quest.id !== id) }),
    ),
  };
}

export function GuildRecords({ records }: { records: GuildRecordsState }) {
  const { pairing, guild, problem } = records;
  const heading = useRef<HTMLHeadingElement>(null);
  const unreadable = pairing !== null && !guild && problem !== null;

  let state = '';
  if (pairing === null) state = 'Pair with the runner to open your guild records.';
  else if (unreadable) {
    state = problem === 'storage_failed'
      ? 'The runner could not read its guild file. Nothing was changed.'
      : 'The runner sent an unexpected response. Check that the page and the runner are the same version.';
  } else if (!guild) state = 'Opening your guild records.';

  return (
    <section className="records" aria-labelledby="records-heading">
      <h2 id="records-heading" ref={heading} tabIndex={-1}>Guild records</h2>
      <p className="records-state" aria-live="polite">{state}</p>
      {unreadable && (
        <button type="button" onClick={() => { heading.current?.focus(); records.reload(); }}>Try again</button>
      )}
      <div className="panels">
        <MemberRoster records={records} />
        <QuestBoard records={records} />
      </div>
    </section>
  );
}
