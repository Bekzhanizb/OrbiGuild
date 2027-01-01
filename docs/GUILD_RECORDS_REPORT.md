# Stage 02 review report

## Result

A paired page can create, edit and delete guild members and draft quests. The runner
keeps them in a local SQLite file, as accepted in
[ADR 0003](adr/0003-local-definitions.md). Nothing can execute a quest, call a provider
or read the user's files.

## Verification

Environment: Windows 11, Node 24.19.0, npm 11.9.0 for installation, 2027-01-02.

| Check | Result | Evidence |
| --- | --- | --- |
| `npm run check` | PASS | Lint, typecheck, tests, build and documentation |
| Contracts, core | PASS | 13 and 2 tests |
| Storage | PASS | 9 tests; 1 POSIX permission test skipped on Windows |
| Runner | PASS | 40 tests, with ports 4319 and 4320 free |
| Web | PASS | 52 tests |
| `npm audit` | PASS | 0 findings |
| Edge 159.0.4402.78, headless | PASS | 17 checks against the built runner, listed below |
| Keyboard use in Edge | PASS | Against a stub server, at 375, 768 and 1280 pixels |
| Chrome, Firefox, screen readers | NOT RUN | Not tested |
| Linux, macOS and remote CI | NOT RUN | Nothing was pushed at the time of this report |

The Edge run used a temporary data folder. It covered an empty guild, a double save,
Cyrillic, emoji and HTML text, assignment, editing, a file locked by another program, a
runner restart with an unsaved form open, saving that form after pairing again, deletion,
page width, web storage and the runner's terminal output.

## Decisions made during implementation

- All pending migrations run in one transaction, so a failure cannot leave the file
  between versions.
- Text with control characters or broken Unicode is refused, because it could not be
  stored and shown unchanged.
- The token is checked after the whole request body arrives, so a session that ended
  meanwhile cannot write. A local caller that forges the page Origin can therefore make
  the runner parse up to 32 KB without a token.
- An expiring session no longer moves keyboard focus away from a form being written.

## Limitations

- A file locked by another program blocks the runner for up to two seconds per save.
- Text in an open form is lost on page reload, because it is never put in web storage.
- Backups made before a schema change are kept until the user deletes them.
- The heading font covers Latin only; user text uses the system font.
