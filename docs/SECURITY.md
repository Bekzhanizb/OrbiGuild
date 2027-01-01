# Security model

## Current boundary

The UI has no agent connection or execution action. It makes no provider requests and
cannot open the database itself. It contacts the runner only after the user submits a pairing code.
Browser, contracts and core source cannot import Node built-ins, runner or storage code;
ESLint enforces this boundary. No `VITE_*` secret is needed: public build variables
would be visible to every user.

The health listener exposes only read-only `GET /health`. The runner has no API for
files, shell, Git, providers or arbitrary commands. The process inherits its user's OS
permissions; it is not a sandbox. Do not run it as administrator or root.

- Startup validates literal `127.0.0.1` or `::1` before listening. Hostnames,
  wildcard and LAN addresses are rejected. IPv6 uses an IPv6-only socket.
- Requests must come from the configured loopback address and carry exactly one
  matching Host authority including the bound port. Forwarded headers are not
  trusted as authority.
- Any Origin or Fetch Metadata header is rejected, including same-origin browser
  requests. No CORS grants are sent. This is a CLI health surface, not a browser API.
- Queries, fragments, payloads, transfer encoding, upgrade/CONNECT and non-GET
  methods are rejected. Parser errors return a bounded error without debug detail.
- Header size and request/header timeouts are bounded; responses close the socket,
  disable caching and contain no sensitive runtime information.
- Health and application error payloads are parsed with strict contracts before
  serialization. No user-supplied data is reflected in responses or startup errors.

Loopback is not authentication. Another local process can read this health
response. A compromised local machine, OS user or privileged proxy remains outside
this boundary. Do not port-forward or reverse-proxy the runner. Developer tooling
such as Vite is intended for local development only.

## Paired local API

A second listener, fixed at `127.0.0.1:4320`, accepts requests only with the Origin
`http://127.0.0.1:5173`. The user types a one-time code from the runner terminal to get
a token that reads status and edits members and quests for up to 60 minutes. The page holds it in memory only and
the runner keeps only its digest. Enter a code only when the runner printed it.
[ADR 0002](adr/0002-local-pairing.md) lists the threats and what stays undefended.

## Local definitions

Members and quests are stored unencrypted in the user's app-data folder. The folder and
file are limited to the user on Linux and macOS, and inherit the profile's permissions on
Windows. Anyone using the same OS account can read them and their backups, so the forms
warn against entering secrets. Text is validated on write and read, stored with prepared
statements and shown as text only. API errors never include SQL, paths or saved text. A
class or quest never authorizes a run. See [ADR 0003](adr/0003-local-definitions.md).

## Before execution

Review a threat model and add workspace scoping and explicit consent for each new
capability. Health, a paired session and a stored definition must not grant execution. No
arbitrary remote command API is allowed.

The runner alone will handle provider credentials and local tools. Add explicit
permissions for filesystem, shell, network and Git changes, validated tool
parameters, bounded per-task execution, cancellation, event provenance and logs
that redact secrets. Production changes require user consent. None of these
permission or orchestration features exists yet.

## Hosted transport

Do not assume an HTTPS site can securely fetch an HTTP localhost API. Mixed
content, secure contexts and local-network access policies vary across browsers.
The [transport ADR](adr/0001-local-first-web-and-runner.md) defers this path pending
a verified design for a user-paired outbound TLS connection/relay with short-lived
credentials, revocation, consent and workspace scoping.

## Future cloud persistence

Local SQLite is the default. User-owned Supabase is the preferred
optional cloud mode, with a publishable key, end-user Auth and RLS on every exposed
table. Test read/write authorization with at least two users and unauthenticated
access. Neither public clients nor runner may receive a secret/service-role key
or privileged database credentials. No Supabase project is created or contacted by
the application today.

Only user-approved metadata, definitions and task summaries may leave the machine
under that future design. Secrets and arbitrary code/output are excluded by
default. Do not treat cloud storage as execution consent. Direct SQL adapters are
later work with separately scoped least-privilege credentials.

## Supply chain

Direct dependency versions and the root lockfile are pinned. CI uses immutable
action SHAs, read-only repository permissions and a high/critical npm audit gate.
Dependabot proposes npm and GitHub Actions updates; reviews must evaluate changed
install scripts and lockfiles. No untrusted PR runs with repository secrets.
External advisories change; a clean audit is evidence for its run time only.

See the root [reporting policy](../SECURITY.md) and
[branch protection recommendations](GITHUB.md).
