# Stage 01: Secure Local Connection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use
> superpowers:subagent-driven-development or superpowers:executing-plans to
> implement this plan task by task. Steps use checkbox syntax for tracking.

Status: approved on 2027-01-01. This is stage 01B of the
[product plan](../docs/PRODUCT_PLAN.md).

**Goal:** Let the local web page pair with the Local Runner using a code shown in
the runner terminal, then read a validated status, without any execution authority.

**Architecture:** The runner opens a second loopback listener for the browser API;
the existing health listener stays unchanged. The user types a one-time code from
the terminal into the page and receives a short-lived, status-only bearer token
held in page memory. Shared strict schemas validate both directions.

**Tech stack:** Existing TypeScript, Zod, Node `http`/`crypto`, React and Vite. No
new third-party dependencies.

**Spec:** [Roadmap stage 01](../docs/ROADMAP.md),
[ADR 0001](../docs/adr/0001-local-first-web-and-runner.md),
[security model](../docs/SECURITY.md), and ADR 0002 produced by Task 1.

## Design decisions to approve

| Topic | Decision | Reason |
| --- | --- | --- |
| Listener | Separate `http://127.0.0.1:4320`, IPv4 only, fixed port | Health keeps rejecting every browser request |
| Allowed page | Exact Origin `http://127.0.0.1:5173` only | No wildcard, `null`, `localhost` or preview origin |
| Credential | Bearer token in page memory, never a cookie or web storage | Cookies are shared across ports on one host; a header forces a preflight and blocks CSRF |
| Code | 10 random Crockford base32 characters, valid 10 minutes, single use | About 50 bits; five failures rotate it |
| Session | One at a time, 60 minutes, lost on runner restart or page reload | A new pairing replaces the old one |
| Scope | The literal `status:read`; no workspace name or path is returned | Workspace grants do not exist until a later stage |

The cost of memory-only tokens is pairing again after a page reload.

## Global constraints

- Node `>=24.19.0 <25`, npm `>=11.9.0 <12`; preserve the root lockfile.
- Keep AgentNest unchanged. No execution, provider, database or hosted transport.
- Browser, core and contracts source has no Node APIs and no credentials.
- `GET /health`, its schemas and its tests keep their current behavior.
- Never log a token or a submitted code. Errors contain only a fixed code.
- The page still says **Foundation / No connected agents**: a paired runner is not
  a connected agent.
- Work on branch `feature/stage-01-local-connection`. Do not push or merge without
  authorization.

## API

Every response sets `Cache-Control: no-store`. Once Origin has passed, every
response, including errors, carries the exact `Access-Control-Allow-Origin` and
`Vary: Origin`; `Access-Control-Allow-Credentials` is never sent.

| Request | Success | Failure |
| --- | --- | --- |
| `OPTIONS` on a known route | 204; that route's method; headers `authorization, content-type` | 403 `forbidden` |
| `POST /v1/pairing` with `{"protocolVersion":1,"code":"..."}` | 201 `PairingGrant` | 401 `pairing_failed` |
| `GET /v1/status` with bearer token | 200 `LocalStatus` | 401 `unauthorized` |
| `DELETE /v1/session` with bearer token | 204 | 401 `unauthorized` |

Check order: remote address, single exact Host, single exact Origin (403); route
(404); method (405); body and headers (400); credential (401). POST requires
`application/json` and a Content-Length of at most 1024 bytes. Other routes reject
payloads. Queries and transfer encoding are always rejected.

## Files

| File | Responsibility |
| --- | --- |
| `docs/adr/0002-local-pairing.md` | Threat model and accepted decisions |
| `packages/contracts/src/local-api.ts` | Pairing, status and error schemas |
| `apps/runner/src/pairing.ts` | Code and session lifecycle, with no HTTP |
| `apps/runner/src/local-api.ts` | Browser-facing HTTP boundary |
| `apps/web/src/runner-client.ts` | Validated fetch calls |
| `apps/web/src/ConnectionPanel.tsx` | Pair, refresh and disconnect UI |

## Review focus

Each line is pinned by a test in the named task.

1. Code typed in lowercase, with spaces or a hyphen: accepted (Task 5).
2. Runner stopped or restarted while paired: the page stops claiming a connection
   (Task 5).
3. Page reloaded and paired again: works, and the old token stops working (Task 3).
4. Code left in the terminal past expiry: fails, and a fresh code is printed (Task 3).
5. Port 4320 already in use: the runner exits with code 1 and releases 4319 (Task 4).

---

### Task 1: Threat model and scope gate

**Files:** create `docs/adr/0002-local-pairing.md`; modify `AGENTS.md`.

- [ ] Write the ADR from the decisions and API above. Give each threat a mitigation
  and the name of its test: malicious site, DNS rebinding, CSRF, code guessing,
  token theft, replay after revocation, and an abandoned pairing. State that other
  local processes and a compromised OS user remain outside the boundary.
- [ ] In `AGENTS.md`, replace the stage 00 bullet with stage 01 scope: local pairing
  and status are allowed; execution, providers, databases and accounts are not.
- [ ] Run `npm run docs:check`. Expected: exit 0.
- [ ] Commit `docs: specify local pairing`.
- [ ] **Stop for maintainer approval.** ADR 0001 requires this review before code.

### Task 2: Shared contracts

**Files:** create `packages/contracts/src/local-api.ts` and
`packages/contracts/test/local-api.test.ts`; re-export from `src/index.ts`.

**Produces** (strict objects, each with an inferred type of the same base name):

- `PairingRequestSchema`: `protocolVersion: 1`, `code` matching
  `/^[0-9A-HJKMNP-TV-Z]{10}$/`
- `PairingGrantSchema`: `protocolVersion: 1`, `token` matching
  `/^[A-Za-z0-9_-]{43}$/`, `scope: 'status:read'`, `expiresAt` ISO datetime
- `LocalStatusSchema`: `protocolVersion: 1`, `scope: 'status:read'`, `expiresAt`,
  `runner: RunnerStatusSchema`
- `LocalErrorSchema`: `error`, one of `bad_request`, `forbidden`, `not_found`,
  `method_not_allowed`, `pairing_failed`, `unauthorized`

- [ ] Write failing tests: each valid value survives a JSON round trip; version 2,
  an extra field, scope `tasks:run`, a 9-character code, a code containing `I`, and
  `connectedAgents: 1` are each rejected.
- [ ] Run `npm test -w @orbiguild/contracts`. Expected: FAIL, module missing.
- [ ] Implement the schemas and run again. Expected: PASS.
- [ ] Commit `feat(contracts): add local pairing schemas`.

### Task 3: Pairing lifecycle

**Files:** create `apps/runner/src/pairing.ts` and `apps/runner/test/pairing.test.ts`.

**Produces:**

```ts
export function createPairing(options: {
  onCode: (code: string) => void;
  now?: () => number;
}): {
  pair(code: string): PairingGrant | null;
  authorize(token: string): { expiresAt: string } | null;
  revoke(token: string): boolean;
};
```

`onCode` fires on creation and on every rotation. Rotate after success, after the
fifth consecutive failure, and when any attempt arrives after expiry. Generate with
`node:crypto`; keep only a SHA-256 digest of the token and compare digests with
`timingSafeEqual`. Use no timers: check expiry when called.

- [ ] Write failing tests using a fake clock:
  - a correct code returns a grant whose token authorizes; reusing the code is null
  - five wrong codes rotate the code, and the original code then fails
  - at 10 minutes the code fails and `onCode` has received a different one
  - at 60 minutes `authorize` returns null
  - pairing again invalidates the first token
  - `revoke` returns true once, then false, and the token no longer authorizes
- [ ] Run `npm test -w @orbiguild/runner`. Expected: FAIL, module missing.
- [ ] Implement and run again. Expected: PASS.
- [ ] Commit `feat(runner): add pairing lifecycle`.

### Task 4: Browser API listener

**Files:** create `apps/runner/src/local-api.ts` and
`apps/runner/test/local-api.test.ts`; modify `apps/runner/src/cli.ts`.

**Consumes:** `createPairing` and the Task 2 schemas.

**Produces:** `startLocalApi(options: { pairing: ReturnType<typeof createPairing>; port?: number }): Promise<{ url: string; close(): Promise<void> }>`.
The default port is 4320; tests pass 0. Apply the same header-size, timeout,
parser-error, upgrade and CONNECT limits as `server.ts`.

- [ ] Write failing tests over real HTTP:
  - preflight, pair, status, disconnect, then status returns 401
  - missing, duplicate, `null`, `http://localhost:5173` and `https://evil.example`
    Origins return 403 without an allow-origin header
  - a wrong or duplicate Host returns 403
  - a forbidden Origin sending five wrong codes does not rotate the code
  - `text/plain`, a 1025-byte body, malformed JSON, a query and chunked encoding
    return 400
  - a 401 response carries the allow-origin header and no credential material
  - health still returns 403 when a valid Origin is sent
- [ ] Add a CLI test: with 4320 occupied, the process exits 1 and 4319 can be bound.
- [ ] Run `npm test -w @orbiguild/runner`. Expected: new tests FAIL.
- [ ] Implement. The CLI starts both listeners, closes health if the second fails,
  closes both on SIGINT/SIGTERM, and prints `Pairing code: XXXXX-XXXXX`.
- [ ] Run again. Expected: PASS, including all existing health tests.
- [ ] Commit `feat(runner): add authenticated local status API`.

### Task 5: Web connection panel

**Files:** create `apps/web/src/runner-client.ts`, `apps/web/src/ConnectionPanel.tsx`
and `apps/web/test/connection.test.ts`; modify `App.tsx`, `styles.css`,
`test/app.test.ts`, `apps/web/package.json` and the root lockfile.

**Produces:**

```ts
export type RunnerFailure = 'unreachable' | 'pairing_failed' | 'unauthorized' | 'invalid_response';
export type RunnerResult<T> = { ok: true; value: T } | { ok: false; reason: RunnerFailure };
export function createRunnerClient(fetchImpl?: typeof fetch): {
  pair(codeText: string, signal?: AbortSignal): Promise<RunnerResult<PairingGrant>>;
  status(token: string): Promise<RunnerResult<LocalStatus>>;
  disconnect(token: string): Promise<RunnerResult<null>>;
};
```

Use `credentials: 'omit'`. `pair` uppercases the text and strips spaces and hyphens;
text that still fails the schema returns `pairing_failed` without a request.

- [ ] Add `@orbiguild/contracts` at `0.0.0` to the web package and run `npm install`
  with npm 11. Review the lockfile: only the workspace link should change.
- [ ] Write failing tests with a stub fetch and jsdom:
  - ` abcde-fghjk ` is sent as `ABCDEFGHJK`
  - an unknown response field gives `invalid_response`
  - pairing shows **Runner paired**, the last-checked time, and still
    **Foundation / No connected agents**
  - Refresh with a rejected fetch or a 401 removes **Runner paired** and shows the
    code form with an explanation in an `aria-live` region
  - Cancel aborts a pending request and returns to the form
  - Disconnect returns to the form even if the runner is unreachable
  - the token never appears in the DOM, `localStorage` or `sessionStorage`
- [ ] Run `npm test -w @orbiguild/web`. Expected: FAIL.
- [ ] Implement with a labelled input. Status is read after pairing and on Refresh;
  there is no polling. Change the stage label to **Stage 01** and remove the
  "not implemented yet" copy.
- [ ] Run again. Expected: PASS.
- [ ] Commit `feat(web): pair with the local runner`.

### Task 6: Documentation and verification

**Files:** modify `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`,
`docs/DEVELOPMENT.md`, `docs/PRODUCT.md`, `docs/ROADMAP.md`, `docs/DEMO_POLICY.md`;
create `docs/LOCAL_CONNECTION_REPORT.md`.

- [ ] Update every claim that the browser cannot contact the runner. Document the
  pairing steps, port 4320 and the remaining limitations.
- [ ] Run `npm ci` and `npm run check`. Expected: exit 0.
- [ ] Run `npm run dev` and check pairing, reload, runner restart and disconnect in
  current Chrome, Edge and Firefox. Record versions, results and anything not run.
- [ ] Commit `docs: document local pairing`.

## Done when

- All listed tests and `npm run check` pass on Node 24 and npm 11.
- No route can execute anything, read files or accept a command.
- The report separates passed, failed and unavailable checks.
