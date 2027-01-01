# Stage 01 review report

## Result

Stage 01A replaces the plain page with an empty guild hall. Stage 01B lets that page
pair with the Local Runner and read its status. Nothing can execute a task, read files
or accept a command. The accepted design is [ADR 0002](adr/0002-local-pairing.md).

## Verification

Environment: Windows 11, Node 24.19.0, npm 11.9.0 for installation, 2027-01-01.

| Check | Result | Evidence |
| --- | --- | --- |
| `npm run check` | PASS | Lint, typecheck, tests, build and documentation |
| Web tests | PASS | 20 of 20 |
| Contracts and core tests | PASS | 7 of 7 and 2 of 2 |
| Runner tests | PASS | 26 of 26, with ports 4319 and 4320 free |
| Edge 159.0.4402.78, headless | PASS | Scenarios below, against the built runner |
| Chrome and Firefox | NOT RUN | Not installed on this computer |
| Linux and remote CI | NOT RUN | Nothing was pushed |
| `npm audit` | PASS | 0 findings after updating 13 that predated this work |

The browser run covered a wrong code, a lowercase code, refresh, reload, pairing again,
disconnect, runner restart and a stopped runner. Port 5173 was first occupied, so the test
browser mapped it to another Vite server; the page Origin was still
`http://127.0.0.1:5173`. The health port was 4331 for the same reason.

## Decisions made during implementation

- The runner prints a code only after it owns port 4320, so a process already holding
  that port is never offered one.
- Cancelling revokes a grant that arrives late. If the answer never reaches the page,
  that session expires or is replaced by the next pairing.
- The page also stops showing a pairing when its 60 minutes end.

## Limitations

Reloading the page or restarting the runner requires a new code. The page does not
poll, so it shows when it last checked. `npm run preview` uses another origin and cannot
pair.
