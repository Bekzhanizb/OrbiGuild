# Stage 02: Members and Quests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use
> superpowers:subagent-driven-development or superpowers:executing-plans to
> implement this plan task by task. Steps use checkbox syntax for tracking.

Status: approved on 2027-01-02.

**Goal:** Let the user create guild members and draft quests in the browser and keep
them in a local SQLite file, without any way to execute them.

**Architecture:** A new Node-only `storage` package owns the file, migrations and
queries. The runner opens it and adds definition routes to the paired local API. The
page shows a member roster and a quest board once paired, using shared schemas.

**Tech stack:** Existing stack plus Node's built-in `node:sqlite`. No new third-party
dependencies.

**Spec:** [Product plan, stage 02](../docs/PRODUCT_PLAN.md),
[ADR 0002](../docs/adr/0002-local-pairing.md),
[security model](../docs/SECURITY.md), and ADR 0003 produced by Task 1.

## Design decisions to approve

| Topic | Decision | Reason |
| --- | --- | --- |
| SQLite driver | `node:sqlite` | Needs no native install script. Node 24 calls it a release candidate, so only the storage package may import it |
| File | `guild.db` in the user's app-data folder, outside the repository | Cannot be committed by accident; survives a reinstall |
| Permission | Pairing grants `status:read` and `definitions:write` | One code, but both the terminal and page say what it allows |
| API version | Local API becomes `/v2` with `protocolVersion: 2`; `/v1` is removed | The grant changes; page and runner ship together. Health stays at version 1 |
| Classes | Scribe (writing), Smith (code), Scout (research), Warden (review) | A class is a label and grants nothing |
| Quest state | `draft` only | Nothing can run, so no other state would be true |
| Deleting a member | Their quests stay, unassigned | Quest text is not lost |
| Migration failure | Restore nothing, change nothing, refuse to start | A backup is made first and the original is never half-migrated |

**Data location:** `%LOCALAPPDATA%\OrbiGuild` on Windows,
`~/Library/Application Support/OrbiGuild` on macOS, and
`$XDG_DATA_HOME/orbiguild` or `~/.local/share/orbiguild` on Linux.
`ORBIGUILD_DATA_DIR` overrides it with an absolute path.

## Global constraints

- Node `>=24.19.0 <25`, npm `>=11.9.0 <12`; preserve the root lockfile.
- No execution, provider, credential field, account, Supabase or cloud sync.
- Browser, core and contracts source has no Node APIs. `apps/web` never imports storage.
- `GET /health`, its schemas and its tests keep their current behavior.
- Pairing, session, Host, Origin and logging rules from ADR 0002 still apply.
- Never log member or quest text. API errors never include SQL, paths or user text.
- The page still says **Foundation / No connected agents**: a defined member is not a
  connected agent. The scene still shows no characters.
- Tests use temporary folders and never open the user's real database.
- Work on branch `feature/stage-02-guild-records`. Do not push or merge without
  authorization.

## Data

Text is trimmed before validation. Lengths count UTF-16 code units. IDs are lowercase
UUIDs made by the page, so repeating a save cannot create a duplicate.

| Record | Fields the page sends | Added by the runner |
| --- | --- | --- |
| Member | `name` 1-40, `class`, `instructions` 0-4000 | `id`, `createdAt`, `updatedAt` |
| Quest | `title` 1-80, `goal` 1-4000, `assigneeId` or null | `id`, `state: 'draft'`, `createdAt`, `updatedAt` |

Limits: 50 members and 200 quests. Names may repeat.

## API

All routes need a bearer token with the scope shown, and keep the ADR 0002 check order.

| Request | Scope | Success |
| --- | --- | --- |
| `POST /v2/pairing`, `GET /v2/status`, `DELETE /v2/session` | As today | As today, with `scopes` |
| `GET /v2/guild` | `definitions:write` | 200 `{ protocolVersion, members, quests }`, oldest first |
| `PUT /v2/members/{id}`, `PUT /v2/quests/{id}` | `definitions:write` | 200 with the saved record; creates or replaces |
| `DELETE /v2/members/{id}`, `DELETE /v2/quests/{id}` | `definitions:write` | 204, also when already absent |

New errors: 409 `limit_reached`, 409 `unknown_member` for a missing assignee, and 500
`storage_failed`. Bodies are at most 32768 bytes for PUT and 1024 for pairing. An ID that
is not a lowercase UUID gives 404.

## Files

| File | Responsibility |
| --- | --- |
| `docs/adr/0003-local-definitions.md` | Scope, storage and migration decisions |
| `packages/contracts/src/definitions.ts` | Member, quest and guild schemas |
| `packages/storage/src/migrations.ts` | Ordered schema changes |
| `packages/storage/src/index.ts` | Open, migrate and query the file |
| `apps/runner/src/data-dir.ts` | Resolve the data folder |
| `apps/runner/src/definitions-api.ts` | Definition routes |
| `apps/web/src/GuildRecords.tsx` | Load records and own their state |
| `apps/web/src/MemberRoster.tsx`, `apps/web/src/QuestBoard.tsx` | Lists and forms |

## Review focus

Each line is pinned by a test in the named task.

1. Session expires while a long quest is being written: the text stays and can be saved
   after pairing again (Task 6).
2. Database made by a newer version, or not a database: the runner refuses to start and
   the file is unchanged (Task 3).
3. Disk full or file locked during a save: the page says it was not saved and keeps the
   text (Tasks 4 and 6).
4. Cyrillic, emoji, quotes and HTML in text: stored and shown exactly, never as markup
   (Tasks 3 and 6).
5. Save pressed twice, or a response lost and retried: one record exists (Tasks 3 and 6).

---

### Task 1: Decision record

**Files:** create `docs/adr/0003-local-definitions.md`; modify `AGENTS.md`, ADR 0002.

- [ ] Write ADR 0003 from the decisions, data and API above. State the new risks: a
  stolen token can now read, change and delete definitions; the file is not encrypted
  and anyone using this OS account can read it. Record that a definition never grants
  permission to run anything.
- [ ] Mark in ADR 0002 that its scope and version are extended by ADR 0003.
- [ ] Update the milestone and database bullets in `AGENTS.md` to stage 02: local SQLite
  definitions are allowed; execution, providers, accounts and Supabase are not.
- [ ] Run `npm run docs:check`. Expected: exit 0.
- [ ] Commit `docs: specify local definitions`.
- [ ] Maintainer approval of ADR 0003: given with this plan on 2027-01-02.

### Task 2: Shared contracts

**Files:** create `packages/contracts/src/definitions.ts` and
`packages/contracts/test/definitions.test.ts`; modify `src/local-api.ts`, `src/index.ts`
and `test/local-api.test.ts`.

**Produces** (strict objects with inferred types of the same base name):

- `RecordIdSchema`, `MemberClassSchema` (`scribe`, `smith`, `scout`, `warden`)
- `MemberInputSchema`, `MemberSchema`, `QuestInputSchema`, `QuestSchema`, `GuildSchema`
- `MAX_MEMBERS = 50`, `MAX_QUESTS = 200`
- `PairingRequestSchema`, `PairingGrantSchema` and `LocalStatusSchema` at version 2. The
  last two replace `scope` with `scopes`, exactly `['status:read', 'definitions:write']`
- `LocalErrorSchema` with the three new errors

- [ ] Write failing tests: names of 1 and 40 characters pass; empty, blank and 41 fail;
  text is trimmed; quest state `running`, class `wizard`, an `apiKey` field, an uppercase
  UUID and a version 1 grant are rejected.
- [ ] Run `npm test -w @orbiguild/contracts`. Expected: FAIL.
- [ ] Implement and run again. Expected: PASS.
- [ ] Commit `feat(contracts): add member and quest schemas`.

Runner and web do not compile until Tasks 4 and 5; run only the workspace tests named in
each task until then.

### Task 3: Storage package

**Files:** create `packages/storage/` with `package.json`, both tsconfig files,
`src/migrations.ts`, `src/index.ts` and `test/storage.test.ts`; modify the root
`build:shared` script, the lockfile and `eslint.config.js`.

**Produces:**

```ts
export class StorageError extends Error {
  readonly code: 'unreadable' | 'foreign_file' | 'newer_version' | 'migration_failed'
    | 'limit_reached' | 'unknown_member' | 'storage_failed';
}
export function openStorage(directory: string, options?: { now?: () => Date }): {
  readGuild(): { members: Member[]; quests: Quest[] };
  saveMember(id: string, input: MemberInput): Member;
  deleteMember(id: string): void;
  saveQuest(id: string, input: QuestInput): Quest;
  deleteQuest(id: string): void;
  close(): void;
};
```

Use `STRICT` tables, prepared statements, foreign keys with `ON DELETE SET NULL`, a
2000 ms busy timeout and the default rollback journal. Identify the file with
`application_id` `0x4F524247` and the schema with `user_version`. Run all pending
migrations and the version change in one `BEGIN IMMEDIATE` transaction. Before migrating an existing
file, write `guild.v<old>.<timestamp>.bak` with `VACUUM INTO`. An empty or missing file is
new; any other file without the ID is foreign. Create the folder with mode 0700 and the
file with 0600 where the OS supports it. Parse every row with the shared schemas.

- [ ] Write failing tests in temporary folders:
  - records survive close and reopen; updating keeps `createdAt` and moves `updatedAt`
  - `Кузнец ⚒️ <b>"'; DROP TABLE members;--` comes back exactly
  - saving the same ID twice leaves one record
  - deleting a member leaves the quest with `assigneeId: null`
  - an unknown assignee throws `unknown_member`; the 51st member and 201st quest throw
    `limit_reached`, while updating an existing record at the limit works
  - garbage bytes, a foreign SQLite file and `user_version` 999 throw `unreadable`,
    `foreign_file` and `newer_version`, and the file bytes stay identical
  - a deliberately failing second migration throws `migration_failed`, leaves version 1
    data readable, and leaves a backup that opens
  - a write blocked by another connection throws `storage_failed`
- [ ] Run `npm test -w @orbiguild/storage`. Expected: FAIL.
- [ ] Implement, adding storage to the packages that `apps/web`, core and contracts may
  not import. Accept an optional migration list through an internal function so the
  failure test needs no public option. Run again. Expected: PASS.
- [ ] Commit `feat(storage): keep guild definitions in SQLite`.

### Task 4: Runner API

**Files:** create `apps/runner/src/data-dir.ts`, `apps/runner/src/definitions-api.ts`,
`apps/runner/test/data-dir.test.ts` and `apps/runner/test/definitions-api.test.ts`;
modify `local-api.ts`, `pairing.ts`, `cli.ts`, `package.json` and existing tests.

**Consumes:** `openStorage` and the Task 2 schemas.

**Produces:**

- `resolveDataDirectory(platform: NodeJS.Platform, environment: Record<string, string | undefined>, home: string): string`
- `startLocalApi` with a required `storage: ReturnType<typeof openStorage>` option

- [ ] Write failing tests:
  - each platform default, the override, and rejection of a relative override
  - create, read, update and delete members and quests over real HTTP
  - every definition route returns 401 without a token and after disconnect, and 403 for
    a hostile Origin or Host, leaving storage unchanged
  - a 32769-byte body, unknown field or malformed JSON gives 400; a bad ID gives 404
  - preflight on an ID route allows `PUT, DELETE` and nothing else
  - each storage error maps to its status; a thrown SQL error gives 500 with the body
    exactly `{"error":"storage_failed"}`
  - `/v1/status` gives 404, and existing health tests pass unchanged
- [ ] Extend the CLI tests: every spawned runner sets `ORBIGUILD_DATA_DIR` to a temporary
  folder. An unreadable database exits 1, prints the reason and its path, prints no
  pairing code, and frees both ports.
- [ ] Run `npm test -w @orbiguild/runner`. Expected: new tests FAIL.
- [ ] Implement. Open storage before the listeners and close it last. Print the data
  folder, then `Pairing lets the page read status and edit members and quests.`
- [ ] Run again. Expected: PASS.
- [ ] Commit `feat(runner): add member and quest API`.

### Task 5: Web client and session

**Files:** modify `apps/web/src/runner-client.ts`, `ConnectionPanel.tsx`, `App.tsx` and
`apps/web/test/connection.test.ts`; create `apps/web/src/session.ts`.

**Produces:** client methods `guild(token)`, `saveMember(token, id, input)`,
`deleteMember(token, id)`, `saveQuest(token, id, input)` and `deleteQuest(token, id)`,
each returning `Promise<RunnerResult<T>>`. `RunnerFailure` gains `limit_reached`,
`unknown_member` and `storage_failed`.

`session.ts` exports `useRunnerSession(client)`, which takes over the token, expiry and
pair, refresh, cancel and disconnect logic now inside `ConnectionPanel`. It also exposes
`call<T>(request: (token: string) => Promise<RunnerResult<T>>): Promise<RunnerResult<T>>`.
A call that returns `unauthorized` or `unreachable` ends the pairing. The token itself is
never exposed to components.

- [ ] Write failing tests: each method sends the right route, version 2 and no ambient
  credentials; an out-of-contract record gives `invalid_response`; `unauthorized` from a
  save returns the page to the pairing form. Keep every existing connection test.
- [ ] Run `npm test -w @orbiguild/web`. Expected: FAIL.
- [ ] Implement. The paired panel now says "This page can read status and edit members
  and quests. It cannot run them." Run again. Expected: PASS.
- [ ] Commit `feat(web): share the paired session`.

### Task 6: Roster and quest board

**Files:** create `GuildRecords.tsx`, `MemberRoster.tsx`, `QuestBoard.tsx` in
`apps/web/src` and `apps/web/test/guild-records.test.ts`; modify `App.tsx`, `styles.css`,
`test/app.test.ts` and `docs/VISUAL_STYLE.md`.

Exact copy:

- Not paired: "Pair with the runner to open your guild records."
- No members: "No members yet. Add one to describe an agent you want."
- No quests: "No quests yet. Write one down for later."
- Each quest: "Draft. Quests cannot run yet."
- Both forms: "Saved as plain text on this computer. Do not enter passwords or keys."

The lead paragraph is fixed when unpaired: "Your guild hall is quiet. No agents are
connected and no quests are running." When paired it adds the saved counts.

- [ ] Write failing tests:
  - adding, editing and deleting a member and a quest, with an assignee
  - class labels show their meaning, such as "Smith (code)"
  - deletion asks for confirmation in the page and names the record; deleting a member
    says that their quests will become unassigned
  - pressing Save twice sends one ID, and a retry after a lost response reuses it
  - after `storage_failed`, `unreachable` or `unauthorized` the form keeps its text, says
    it was not saved, and saving works after pairing again
  - losing the pairing removes saved records from the page, but not an unsaved form
  - `<img src=x onerror=alert(1)>` as a name creates no `img` element
  - labels, error association, focus after save and delete, and `aria-live` results
  - no run button, progress, experience points or levels appear
  - nothing is written to web storage
- [ ] Run `npm test -w @orbiguild/web`. Expected: FAIL.
- [ ] Implement and run again. Expected: PASS.
- [ ] Commit `feat(web): add member roster and quest board`.

### Task 7: Documentation and verification

**Files:** modify `README.md`, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`,
`docs/SECURITY.md`, `docs/DEVELOPMENT.md`, `docs/PRODUCT.md`, `docs/ROADMAP.md` and
`docs/DEMO_POLICY.md`; create `docs/GUILD_RECORDS_REPORT.md`.

- [ ] Document the data location, backup and restore steps, full deletion, and the
  override. Correct every claim that no database exists.
- [ ] Run `npm ci`, `npm run check` and `npm audit --audit-level=high`. Expected: exit 0.
- [ ] In a real browser with a temporary data folder: create, edit and delete records,
  restart the runner, pair again and confirm the data. Check 375, 768 and 1280 pixels and
  keyboard-only use. Record versions, results and anything not run.
- [ ] Commit `docs: document guild records`.

## Order of work

Tasks 1 to 3 are sequential. After Task 3, the runner (Task 4) and the web work (Tasks 5
and 6) touch separate files and can run in parallel. Task 7 comes last.

## Not in this stage

Running quests, providers, API keys, file access, quest history, import and export,
search, sync, and automatic status refresh.

## Done when

- A member and a quest survive a runner restart.
- No failed save or migration loses existing data or text being typed.
- No route can execute anything, and `npm run check` and the audit pass.
