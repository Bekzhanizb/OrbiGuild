import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { RunnerFailure, RunnerResult } from './runner-client.js';

type Values = Record<string, string | null>;
type Errors<F> = Partial<Record<keyof F, string>>;
type Draft<F> = { id: string; isNew: boolean; values: F };
type Issue = { code?: string; path: PropertyKey[] };
type Schema<I> = { safeParse(input: unknown): { success: true; data: I } | { success: false; error: { issues: Issue[] } } };

export type FormProps<F> = {
  values: F;
  errors: Errors<F>;
  change: (values: Partial<F>) => void;
};

type Props<R, F, I> = {
  /** Used in copy, element IDs and button names. */
  kind: 'member' | 'quest';
  heading: string;
  emptyText: string;
  deleteWarning?: string;
  limit: number;
  /** null while the saved records are not available. */
  records: R[] | null;
  pairing: number | null;
  nameOf: (record: R) => string;
  blank: F;
  valuesOf: (record: R) => F;
  schema: Schema<I>;
  rules: { [K in keyof F]?: { empty: string; max: number } };
  save: (id: string, input: I) => Promise<RunnerResult<R>>;
  remove: (id: string) => Promise<RunnerResult<null>>;
  renderFields: (form: FormProps<F>) => ReactNode;
  renderRecord: (record: R) => ReactNode;
};

function saveProblem(reason: RunnerFailure | null, paired: boolean, kind: string, limit: number): string {
  if (!paired) {
    const start = reason === 'unreachable' ? 'Not saved: the runner did not confirm it.' : 'Not saved.';
    return `${start} Your text is still here. Pair with the runner again, then save.`;
  }
  switch (reason) {
    case null: return '';
    case 'storage_failed':
      return 'Not saved. The runner could not write to its guild file. Your text is still here. Check for a full disk, then save again.';
    case 'limit_reached':
      return `Not saved. The guild already has ${limit} ${kind}s. Your text is still here. Delete a ${kind}, then save again.`;
    case 'unknown_member':
      return 'Not saved. The chosen member no longer exists. Your text is still here. Choose someone else or no one, then save again.';
    case 'invalid_response':
      return 'Not saved: the runner sent an unexpected response. Your text is still here. Check that the page and the runner are the same version.';
    default: return 'Not saved yet. Your text is still here. Save it again.';
  }
}

function deleteProblem(reason: RunnerFailure): string {
  if (reason === 'storage_failed') return 'Not deleted. The runner could not write to its guild file.';
  if (reason === 'unauthorized') return 'Not deleted. The session ended.';
  return 'The runner did not confirm the deletion. Pair again to check.';
}

/** A list of saved records with one form. The form outlives the pairing, so unsaved text is never lost. */
export function RecordPanel<R extends { id: string }, F extends Values, I>(props: Props<R, F, I>) {
  const { kind, records, pairing, nameOf } = props;
  const [draft, setDraft] = useState<Draft<F> | null>(null);
  const [errors, setErrors] = useState<Errors<F>>({});
  const [failure, setFailure] = useState<RunnerFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  // Only a notice without a record name may stay after the pairing ends.
  const [notice, setNotice] = useState<{ text: string; stays: boolean } | null>(null);
  const working = useRef(false);
  const currentPairing = useRef(pairing);
  const panel = useRef<HTMLElement>(null);
  const focusNext = useRef<string[]>([]);

  useEffect(() => {
    currentPairing.current = pairing;
    setConfirming(null);
    if (pairing !== null) setNotice(null);
  }, [pairing]);

  // Controls disappear when a form or question closes. Move focus to the first of these that exists,
  // unless the user has already moved elsewhere on the page.
  useEffect(() => {
    const ids = focusNext.current;
    const page = panel.current?.ownerDocument;
    if (ids.length === 0 || !page) return;
    focusNext.current = [];
    const focused = page.activeElement;
    if (focused && focused.tagName !== 'BODY' && !panel.current?.contains(focused)) return;
    for (const id of ids) {
      const target = page.getElementById(id);
      if (target) return target.focus();
    }
  });

  const paired = pairing !== null;
  const headingId = `${kind}-heading`;
  const shownNotice = notice && (paired || notice.stays) ? notice.text : '';

  function show(id: string, isNew: boolean, values: F) {
    setDraft({ id, isNew, values });
    setErrors({});
    setFailure(null);
    setNotice(null);
    setConfirming(null);
    focusNext.current = [`${kind}-${Object.keys(values)[0]}`];
  }

  function close(...focus: string[]) {
    setDraft(null);
    setErrors({});
    setFailure(null);
    focusNext.current = [...focus, headingId, 'records-heading'];
  }

  function explain(values: F, issues: Issue[]): Errors<F> {
    const found: Errors<F> = {};
    for (const { code, path } of issues) {
      const key = path[0] as keyof F;
      const rule = props.rules[key];
      if (!rule || found[key]) continue;
      if (code === 'too_small') found[key] = rule.empty;
      else if (code === 'too_big') found[key] = `Use ${rule.max} characters or fewer. This has ${values[key]?.trim().length}.`;
      else found[key] = 'This has control characters that cannot be saved. Remove them.';
    }
    return found;
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || working.current) return;
    setNotice(null);
    setFailure(null);
    const parsed = props.schema.safeParse(draft.values);
    if (!parsed.success) {
      const found = explain(draft.values, parsed.error.issues);
      setErrors(found);
      focusNext.current = Object.keys(draft.values).filter((key) => found[key]).map((key) => `${kind}-${key}`);
      return;
    }
    setErrors({});
    working.current = true;
    setSaving(true);
    const result = await props.save(draft.id, parsed.data);
    working.current = false;
    setSaving(false);
    if (!result.ok) {
      setFailure(result.reason);
      if (result.reason === 'unknown_member') focusNext.current = [`${kind}-assigneeId`];
      return;
    }
    const samePairing = currentPairing.current === pairing;
    setNotice(samePairing
      ? { text: `Saved ${nameOf(result.value)}.`, stays: false }
      : { text: `The ${kind} was saved.`, stays: true });
    close(`${kind}-${draft.id}-name`);
  }

  async function remove(record: R) {
    if (working.current) return;
    working.current = true;
    const result = await props.remove(record.id);
    working.current = false;
    setConfirming(null);
    if (result.ok) {
      setNotice({ text: `Deleted ${nameOf(record)}.`, stays: false });
      focusNext.current = [headingId];
    } else {
      setNotice({ text: deleteProblem(result.reason), stays: true });
      focusNext.current = [`${kind}-${record.id}-delete`];
    }
  }

  function keep(record: R) {
    setConfirming(null);
    focusNext.current = [`${kind}-${record.id}-delete`];
  }

  function ask(record: R) {
    if (working.current) return;
    setNotice(null);
    setConfirming(record.id);
    focusNext.current = [`${kind}-keep`];
  }

  if (!records && !draft && !shownNotice) return null;

  const saved = draft && records?.some((record) => record.id === draft.id);
  let conflict = '';
  if (draft && records && !saving) {
    if (!draft.isNew && !saved) conflict = `This ${kind} was deleted after you opened it. Saving adds it again.`;
    if (draft.isNew && saved) conflict = `An earlier save reached the runner. Saving again updates that ${kind} and adds no second one.`;
  }
  const invalid = Object.keys(errors).length > 0;

  return (
    <section className={`notice record-panel ${kind}-panel`} aria-labelledby={headingId} ref={panel}>
      <div className="panel-title">
        <h3 id={headingId} tabIndex={-1}>{props.heading}</h3>
        {records && !draft && (
          <button
            id={`${kind}-add`}
            type="button"
            onClick={() => show(crypto.randomUUID(), true, props.blank)}
          >
            Add {kind}
          </button>
        )}
      </div>
      <p className="message" aria-live="polite">{shownNotice}</p>

      {draft && (
        <form className="record-form" aria-labelledby={`${kind}-form-heading`} noValidate onSubmit={(event) => void save(event)}>
          <h4 id={`${kind}-form-heading`}>{draft.isNew ? 'New' : 'Edit'} {kind}</h4>
          <p>Saved as plain text on this computer. Do not enter passwords or keys.</p>
          {props.renderFields({
            values: draft.values,
            errors,
            // Text typed while a save is on its way would be lost when the form closes.
            change: (values) => { if (!working.current) setDraft((now) => now && { ...now, values: { ...now.values, ...values } }); },
          })}
          <div className="message" aria-live="polite">
            {conflict && <p>{conflict}</p>}
            <p>{saving ? 'Saving.' : invalid ? 'Not saved. Check the marked fields.' : saveProblem(failure, paired, kind, props.limit)}</p>
          </div>
          <div className="actions">
            <button type="submit" aria-disabled={saving}>Save {kind}</button>
            <button
              type="button"
              className="secondary"
              aria-disabled={saving}
              onClick={() => { if (!working.current) close(draft.isNew ? `${kind}-add` : `${kind}-${draft.id}-edit`); }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {records?.length === 0 && !draft && <p>{props.emptyText}</p>}
      {records && records.length > 0 && (
        <ul className="records-list">
          {records.map((record) => {
            const name = nameOf(record);
            const id = `${kind}-${record.id}`;
            return (
              <li key={record.id}>
                <h4 id={`${id}-name`} tabIndex={-1}>{name}</h4>
                {props.renderRecord(record)}
                {confirming === record.id ? (
                  <div
                    className="confirm"
                    role="group"
                    aria-labelledby={`${id}-question`}
                    onKeyDown={(event) => { if (event.key === 'Escape' && !working.current) keep(record); }}
                  >
                    <p id={`${id}-question`}>Delete “{name}”? {props.deleteWarning ?? 'This cannot be undone.'}</p>
                    <div className="actions">
                      <button type="button" onClick={() => void remove(record)}>Delete {kind}</button>
                      <button
                        id={`${kind}-keep`}
                        type="button"
                        className="secondary"
                        aria-describedby={`${id}-question`}
                        onClick={() => { if (!working.current) keep(record); }}
                      >
                        Keep {kind}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="actions">
                    {/* Another edit would replace the open form, so only deletion stays available. */}
                    {!draft && (
                      <button
                        id={`${id}-edit`}
                        type="button"
                        className="secondary"
                        aria-label={`Edit ${name}`}
                        onClick={() => show(record.id, false, props.valuesOf(record))}
                      >
                        Edit
                      </button>
                    )}
                    <button
                      id={`${id}-delete`}
                      type="button"
                      className="secondary"
                      aria-label={`Delete ${name}`}
                      onClick={() => ask(record)}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** A labelled text field. Length is checked on save, because maxLength would silently cut pasted text. */
export function TextField({ id, label, hint, value, error, rows, onChange }: {
  id: string;
  label: string;
  hint: string;
  value: string;
  error: string | undefined;
  /** Makes the field multi-line. */
  rows?: number;
  onChange: (value: string) => void;
}) {
  const shared = {
    id,
    value,
    autoComplete: 'off',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': `${error ? `${id}-error ` : ''}${id}-hint`,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {rows ? <textarea rows={rows} {...shared} /> : <input type="text" {...shared} />}
      <p id={`${id}-hint`} className="hint">{hint}</p>
      {error && <p id={`${id}-error`} className="error">{error}</p>}
    </div>
  );
}

/** User text, shortened when long so that one record cannot fill the page. */
export function RecordText({ name, text }: { name: string; text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 280 || text.split('\n').length > 5;
  const label = open ? 'Show less' : 'Show all';
  return (
    <>
      <p className={long && !open ? 'record-text shortened' : 'record-text'}>{text}</p>
      {long && (
        <button
          type="button"
          className="text-button"
          aria-expanded={open}
          aria-label={`${label} text of ${name}`}
          onClick={() => setOpen(!open)}
        >
          {label}
        </button>
      )}
    </>
  );
}
