# OrbiGuild

**Foundation / No connected agents**

OrbiGuild is a new, public, MIT-licensed project for a web interface where people
will create AI agents and observe real work in an interactive office. A separately
controlled Local Runner will execute approved tasks on the user's own machine.
Cloud storage will not mean cloud execution.

Stage 02 shows a pixel-art guild hall, pairs the page with the runner, and keeps guild
members (agent descriptions) and draft quests (tasks) in a local SQLite file. There is no
agent connection, task execution, provider integration, account system or office
simulation yet. No API key or account is needed.
The [product plan](docs/PRODUCT_PLAN.md) describes what comes next.

## Get started

Use **Node.js 24 LTS** (24.19.0 or later within major 24) and **npm 11**
(11.9.0 or later within major 11). The pinned reference versions are Node
**24.19.0** and npm **11.9.0**; see [development and verification](docs/DEVELOPMENT.md).

```sh
git clone https://github.com/Bekzhanizb/OrbiGuild.git
cd OrbiGuild
npm ci
npm run dev
```

Open **http://127.0.0.1:5173**. The page truthfully displays
**Foundation / No connected agents**. The runner listens on
**http://127.0.0.1:4319/health**. Stop both with Ctrl+C. Ports fail closed if already
in use.

To pair, type the `Pairing code` printed in the terminal into the page. The page can
then read the runner status and edit members and quests for up to 60 minutes. Reloading
the page or restarting the runner ends the pairing; saved records stay. They are plain
text on your computer, so do not enter passwords or keys. See
[where the data is](docs/DEVELOPMENT.md#guild-data).

```sh
curl --fail http://127.0.0.1:4319/health
npm run check
```

On Windows PowerShell, use `curl.exe` for the health command. A successful health
response describes only an idle process with zero connected agents:

```json
{"service":"orbiguild-runner","protocolVersion":1,"status":"ok","runner":{"stage":"foundation","state":"idle","connectedAgents":0}}
```

| Command | Purpose |
| --- | --- |
| `npm ci` | Install exactly the committed root lockfile |
| `npm run dev` | Build shared packages, then start the local web shell and runner |
| `npm run typecheck` | Check every workspace and its tests |
| `npm run lint` | Check TypeScript and JavaScript with ESLint |
| `npm test` | Run behavior tests, including real loopback HTTP requests |
| `npm run build` | Build shared libraries, runner and static web assets |
| `npm run docs:check` | Check basic Markdown structure and local links/anchors |
| `npm run check` | Run lint, typecheck, tests, build and documentation checks |

## Architecture

```mermaid
flowchart LR
  Web[React web shell] --> Core[Browser-safe core]
  Core --> Contracts[Validated contracts]
  Runner[Local Node runner] --> Core
  Runner --> Contracts
  CLI[Local HTTP client] -->|GET /health on loopback| Runner
  Web -->|paired status and definitions| Runner
  Runner --> Storage[Storage package]
  Storage --> File[(Local SQLite file)]
```

The browser connection follows [ADR 0002](docs/adr/0002-local-pairing.md) and
[ADR 0003](docs/adr/0003-local-definitions.md). It grants status reading and definition
editing, never execution. The [architecture](docs/ARCHITECTURE.md) describes the future event
flow.

| Workspace | Current responsibility |
| --- | --- |
| `apps/web` | Guild hall page, pairing, member roster and quest board; no Node imports |
| `apps/runner` | Read-only health API and the paired local API |
| `packages/contracts` | Strict, versioned health, pairing, member and quest schemas |
| `packages/storage` | The SQLite file, its migrations and queries; Node only |
| `packages/core` | Pure foundation status creation and presentation |

The health API accepts only literal `127.0.0.1` or `::1` bind addresses, verifies the
exact Host and rejects browser requests. A separate listener on `127.0.0.1:4320` accepts
only the page at `http://127.0.0.1:5173`, and only with a pairing code or session token.
Neither has a command API. See the
[security model](docs/SECURITY.md) and [runner configuration](docs/DEVELOPMENT.md).

## Current scope and roadmap

SQLite is the default storage and needs no configuration.
The maintainer-preferred cloud option is a user-owned Supabase project with a
publishable key, end-user Auth and RLS. Privileged keys never belong in the browser
or runner. Supabase, other SQL databases and providers are future work.

The [product definition](docs/PRODUCT.md) and [roadmap](docs/ROADMAP.md) keep the
foundation separate from future agent execution, permissions, durable events,
and the read-only office renderer. The target layout is intentionally larger
than the five workspaces created today.

## Contribute and report issues

Read [CONTRIBUTING.md](CONTRIBUTING.md), [AGENTS.md](AGENTS.md) and the
[development guide](docs/DEVELOPMENT.md). Small, reviewable changes are welcome.
Report vulnerabilities privately using [SECURITY.md](SECURITY.md), rather than
posting credentials or exploit details in an issue.

Public screenshots and recordings must follow the [demo policy](docs/DEMO_POLICY.md):
show actual behavior, or visibly label fixture-based demonstrations. Stage 02 has
no demo agents or simulated successful work.

This repository has its own history. No AgentNest source, assets or history are
imported, and that repository must remain unchanged. Only
[documented conceptual lessons](docs/ARCHITECTURE.md#agentnest-conceptual-reuse)
may inform later designs, subject to independent implementation and license review.

Licensed under the existing [MIT license](LICENSE).

Suggested repository description: **Web-first AI agent workspace with a separately
controlled local runner.**

Suggested topics: `orbiguild`, `ai-agents`, `local-first`, `typescript`, `react`,
`vite`, `npm-workspaces`, `open-source`. Topics describe direction, not completed
integrations. See [GitHub setup](docs/GITHUB.md) for publication and protection steps.
