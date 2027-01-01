# ADR 0003: Local member and quest definitions

Status: accepted by the maintainer on 2027-01-02; implemented in stage 02.

Date: 2027-01-02.

## Context

Stage 02 lets the user describe guild members (agents) and quests (tasks) in the
browser and keep them between runs. [ADR 0002](0002-local-pairing.md) allows a paired
page to read status only, so storing definitions needs a wider grant and a local file.
Neither may create execution authority.

## Decision

- **Storage:** one SQLite file, `guild.db`, opened only by the runner through
  `packages/storage`. It uses Node's built-in `node:sqlite`, which Node 24 calls a
  release candidate; no other package may import it.
- **Location:** the user's app-data folder, outside the repository.
  `ORBIGUILD_DATA_DIR` can set another absolute path.
- **Permission:** pairing grants `status:read` and `definitions:write`. The terminal and
  the page both say so. All other ADR 0002 rules stay: exact Host and Origin, one-time
  code, one session, 60 minutes, token in page memory.
- **Version:** the local API moves to `/v2` with `protocolVersion: 2`, and `/v1` is
  removed, because the page and runner ship together. Health stays at version 1.
- **Writes:** the page chooses a UUID and sends the whole record with `PUT`, so a retry
  cannot create a duplicate. Limits are 50 members and 200 quests.
- **Meaning:** a class is a label. A quest is always a `draft`. Deleting a member leaves
  their quests unassigned.
- **Migrations:** all pending steps run in one transaction after a backup is written. A newer,
  foreign or unreadable file is never changed, and the runner refuses to start.

The [stage 02 brief](../../prompts/02-members-and-quests.md) defines fields, routes and
tests.

## New risks

| Risk | Response |
| --- | --- |
| A stolen token can read, change and delete definitions | Short session, memory-only token, exact Origin; no execution scope exists |
| The file is not encrypted | Folder and file are limited to the user where the OS supports it; forms warn against entering secrets |
| Anyone using the same OS account can read the file and its backups | Outside the boundary, as in ADR 0002 |
| Stored text is hostile markup or SQL | Prepared statements, shared schemas on read and write, text-only rendering |
| A failed update damages data | Backup, transaction, and refusal to start |
| Later stages treat stored text as permission | A definition never authorizes a run; stage 03 needs its own consent design |

Backups contain the same text as the database and are not deleted automatically.

## Consequences

The runner now keeps user data, so documentation must explain where it is and how to back
it up, restore it and delete it. A change in `node:sqlite` affects one package. Supabase,
accounts and sync remain out of scope.
