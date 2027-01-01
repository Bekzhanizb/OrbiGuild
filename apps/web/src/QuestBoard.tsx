import { MAX_QUESTS, QuestInputSchema, type Quest, type QuestInput } from '@orbiguild/contracts';
import { RecordPanel, RecordText, TextField } from './RecordPanel.js';
import type { GuildRecordsState } from './GuildRecords.js';

const BLANK: QuestInput = { title: '', goal: '', assigneeId: null };

export function QuestBoard({ records }: { records: GuildRecordsState }) {
  const members = records.guild?.members ?? null;
  const memberName = (id: string | null) => members?.find((member) => member.id === id)?.name;

  return (
    <RecordPanel
      kind="quest"
      heading="Quest board"
      emptyText="No quests yet. Write one down for later."
      limit={MAX_QUESTS}
      records={records.guild?.quests ?? null}
      pairing={records.pairing}
      nameOf={(quest: Quest) => quest.title}
      blank={BLANK}
      valuesOf={(quest): QuestInput => ({ title: quest.title, goal: quest.goal, assigneeId: quest.assigneeId })}
      schema={QuestInputSchema}
      rules={{ title: { empty: 'Enter a title.', max: 80 }, goal: { empty: 'Enter a goal.', max: 4000 } }}
      save={records.saveQuest}
      remove={records.deleteQuest}
      renderRecord={(quest) => {
        const assignee = memberName(quest.assigneeId);
        return (
          <>
            <p className="tag">Draft. Quests cannot run yet.</p>
            <RecordText name={quest.title} text={quest.goal} />
            <p className="assignee">{assignee === undefined ? 'Unassigned' : `Assigned to ${assignee}`}</p>
          </>
        );
      }}
      renderFields={({ values, errors, change }) => {
        const unlisted = values.assigneeId !== null && memberName(values.assigneeId) === undefined;
        const deleted = unlisted && members !== null;
        return (
          <>
            <TextField
              id="quest-title"
              label="Title"
              hint="Up to 80 characters."
              value={values.title}
              error={errors.title}
              onChange={(title) => change({ title })}
            />
            <TextField
              id="quest-goal"
              label="Goal"
              hint="What should be true when the quest is done? Up to 4000 characters."
              rows={8}
              value={values.goal}
              error={errors.goal}
              onChange={(goal) => change({ goal })}
            />
            <div className="field">
              <label htmlFor="quest-assigneeId">Assigned to</label>
              <select
                id="quest-assigneeId"
                value={values.assigneeId ?? ''}
                aria-invalid={deleted || undefined}
                aria-describedby={deleted ? 'quest-assigneeId-error' : undefined}
                onChange={(event) => change({ assigneeId: event.target.value || null })}
              >
                <option value="">No one yet</option>
                {unlisted && (
                  <option value={values.assigneeId ?? ''}>{deleted ? 'Deleted member' : 'Chosen member (pair to see the name)'}</option>
                )}
                {members?.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
              </select>
              {deleted && (
                <p id="quest-assigneeId-error" className="error">The chosen member was deleted. Choose someone else or no one.</p>
              )}
            </div>
          </>
        );
      }}
    />
  );
}
