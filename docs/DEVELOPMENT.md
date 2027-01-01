# Development

## Prerequisites and reproducibility

The reference toolchain is Node **24.19.0** (supported LTS major 24) and npm
**11.9.0**. `.nvmrc`, `.node-version` and `packageManager` document these exact
versions; `engines` with `.npmrc` requires Node 24.19+ within major 24 and npm
11.9+ within major 11. Other majors are intentionally not claimed as supported.

```sh
node --version
npm --version
npm ci
npm run check
```

`npm ci` uses the committed root lockfile. Run commands at the repository root;
there are no child lockfiles or global build tools. Dependency changes use
`npm install`, then review the manifest and lockfile together. The sandbox used
for the initial implementation needs `NPM_CONFIG_CACHE=/tmp/orbiguild-npm-cache`
because its default home cache is not writable; ordinary installations do not
need this setting.

## Start and stop

```sh
npm run dev
```

This builds contracts, core and storage, then runs Vite and the runner concurrently.
Open `http://127.0.0.1:5173`. Query health from a local CLI:

```sh
curl --fail http://127.0.0.1:4319/health
```

Use `curl.exe` on Windows PowerShell. A browser address bar or cross-origin fetch
may be rejected intentionally. To pair the page, enter the `Pairing code` printed by the
runner. The code changes after each use, after five failures, or when used after 10
minutes. The UI does not poll. Ctrl+C stops both
processes. The runner handles SIGINT/SIGTERM and closes active connections. Port
collisions fail instead of silently moving to a different port.

Web and runner source are watched. Changes to shared packages require restarting
`npm run dev` to rebuild their `dist` exports. There is no multi-package watch
orchestration beyond this small development script.

For separate terminals, first run `npm run build:shared`, then use
`npm run dev -w @orbiguild/web` and `npm run dev -w @orbiguild/runner`.
After `npm run build`, run the compiled runner with
`npm run start -w @orbiguild/runner`. Web output is `apps/web/dist`; this stage
does not install a production hosting service or deploy any assets.

## Guild data

Members and quests are kept in `guild.db`. The runner prints its folder at startup.

| System | Default folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\OrbiGuild` |
| macOS | `~/Library/Application Support/OrbiGuild` |
| Linux | `$XDG_DATA_HOME/orbiguild`, or `~/.local/share/orbiguild` |

Stop the runner before copying or replacing these files.

- **Back up:** copy `guild.db` somewhere safe. If `guild.db-journal` exists, the last run
  ended abruptly: start and stop the runner once before copying.
- **Restore:** move the current `guild.db` away, then put the copy in its place under that
  name. The runner also writes `guild.v<version>.<time>.bak` before it changes the
  database structure; rename a copy of it to `guild.db` to go back to an older version.
- **Delete everything:** delete the folder, including the `.bak` files.

Use `ORBIGUILD_DATA_DIR` with a temporary folder to try changes without touching your own
records. The tests always do.

## Runner configuration

The pairing API always uses `127.0.0.1:4320` and the page must be served from
`http://127.0.0.1:5173`; neither is configurable. The CLI tests need ports 4319 and 4320
free, so stop `npm run dev` before running them.

Only these three variables are read, plus the system's own app-data folder settings. No
`.env` file, credentials or database configuration is required. The runner does not load dotenv files.

| Variable | Default | Accepted values |
| --- | --- | --- |
| `ORBIGUILD_RUNNER_HOST` | `127.0.0.1` | Literal `127.0.0.1` or `::1` only |
| `ORBIGUILD_RUNNER_PORT` | `4319` | Decimal 1024–65535; `0` selects a free test/local port |
| `ORBIGUILD_DATA_DIR` | See [guild data](#guild-data) | An absolute folder path |

Port text cannot contain whitespace, signs, leading zeroes, fractions or exponent
notation. Invalid configuration exits unsuccessfully before binding. With port
zero, use the actual URL printed at startup. The exact Host header must match that
address and port; `localhost` aliases are intentionally rejected.

Bash:

```sh
ORBIGUILD_RUNNER_HOST=::1 ORBIGUILD_RUNNER_PORT=4320 npm run dev -w @orbiguild/runner
curl --fail 'http://[::1]:4320/health'
```

PowerShell:

```powershell
$env:ORBIGUILD_RUNNER_HOST = '::1'
$env:ORBIGUILD_RUNNER_PORT = '4320'
npm run dev -w @orbiguild/runner
```

The process stays in the foreground. Never expose it with a proxy or port forward.
It rejects payloads, non-GET methods, queries, hostile/missing/duplicate Host,
browser Origin/Fetch Metadata and upgrades. Errors contain only a contract-defined
code. See the [security model](SECURITY.md).

## Checks

`npm run check` runs ESLint, workspace typechecks, Node behavior tests through
tsx, builds and documentation checks. Shared builds run before tests and
typechecks so a clean checkout resolves package exports. Tests include real HTTP
and raw TCP requests, invalid startup input, strict contract rejection, and
semantic HTML rendering. There are no snapshot-only tests or real provider calls.

Documentation checks enforce one top-level heading, closed language-tagged code
fences, no trailing whitespace and a final newline, then verify inline
repository-local links and heading anchors. This is a small built-in check, not
a complete Markdown linter. Remote links are intentionally not fetched; network
availability is not a prerequisite. The checker does not implement every Markdown
extension. Tests use Node's test runner with the tsx loader and process isolation
disabled, avoiding tsx CLI IPC and ensuring named assertions run in this sandbox.

CI uses `ubuntu-latest` and `windows-latest` on the reference Node/npm versions.
IPv6 tests skip only when the OS reports that loopback IPv6 is unavailable; other
errors fail. A Linux result does not establish a Windows result. See
[the foundation verification report](FOUNDATION_REPORT.md) for exact local checks
and checks not performed. CI configuration is not evidence of a completed run.
