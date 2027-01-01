import { MAX_MEMBERS, MemberInputSchema, type Member, type MemberClass } from '@orbiguild/contracts';
import { RecordPanel, RecordText, TextField } from './RecordPanel.js';
import type { GuildRecordsState } from './GuildRecords.js';

const CLASS_LABELS: Record<MemberClass, string> = {
  scribe: 'Scribe (writing)',
  smith: 'Smith (code)',
  scout: 'Scout (research)',
  warden: 'Warden (review)',
};
const CLASSES = Object.entries(CLASS_LABELS) as [MemberClass, string][];
const BLANK = { name: '', class: 'scribe' as MemberClass, instructions: '' };

export function MemberRoster({ records }: { records: GuildRecordsState }) {
  return (
    <RecordPanel
      kind="member"
      heading="Member roster"
      emptyText="No members yet. Add one to describe an agent you want."
      deleteWarning="Their quests will stay but become unassigned."
      limit={MAX_MEMBERS}
      records={records.guild?.members ?? null}
      pairing={records.pairing}
      nameOf={(member: Member) => member.name}
      blank={BLANK}
      valuesOf={(member) => ({ name: member.name, class: member.class, instructions: member.instructions })}
      schema={MemberInputSchema}
      rules={{ name: { empty: 'Enter a name.', max: 40 }, instructions: { empty: '', max: 4000 } }}
      save={records.saveMember}
      remove={records.deleteMember}
      renderRecord={(member) => (
        <>
          <p className="tag">{CLASS_LABELS[member.class]}</p>
          {member.instructions && <RecordText name={member.name} text={member.instructions} />}
        </>
      )}
      renderFields={({ values, errors, change }) => (
        <>
          <TextField
            id="member-name"
            label="Name"
            hint="Up to 40 characters."
            value={values.name}
            error={errors.name}
            onChange={(name) => change({ name })}
          />
          <fieldset className="field" aria-describedby="member-class-hint">
            <legend>Class</legend>
            <div className="choices">
              {CLASSES.map(([value, label]) => (
                <label key={value} htmlFor={`member-class-${value}`}>
                  <input
                    id={`member-class-${value}`}
                    type="radio"
                    name="member-class"
                    value={value}
                    checked={values.class === value}
                    onChange={() => change({ class: value })}
                  />
                  {label}
                </label>
              ))}
            </div>
            <p id="member-class-hint" className="hint">A class is a label. It does not allow anything.</p>
          </fieldset>
          <TextField
            id="member-instructions"
            label="Instructions (optional)"
            hint="Up to 4000 characters."
            rows={6}
            value={values.instructions}
            error={errors.instructions}
            onChange={(instructions) => change({ instructions })}
          />
        </>
      )}
    />
  );
}
