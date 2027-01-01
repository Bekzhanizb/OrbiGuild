# ADR 0002: Local pairing and read-only status

Status: proposed; implementation requires maintainer approval of this document.

Date: 2027-01-01.

## Context

[ADR 0001](0001-local-first-web-and-runner.md) requires a reviewed handshake
specification before the web page may contact the runner. Loopback does not
authenticate a caller: any website can attempt requests to a local port, and DNS
rebinding can point an attacker's hostname at it. Stage 01 needs one narrow
capability, reading runner status, and must not create execution authority.

## Decision

The runner opens a second listener at `http://127.0.0.1:4320`. The existing health
listener is unchanged and keeps rejecting all browser requests.

- **Origin:** only the exact Origin `http://127.0.0.1:5173` is accepted. There is no
  wildcard, `null`, `localhost` or credentialed CORS grant.
- **Consent:** the runner prints a one-time code in its terminal. The user types it
  into the page; the page cannot obtain it any other way.
- **Code:** 10 random Crockford base32 characters, valid for 10 minutes. It rotates
  after success, after five consecutive failures, and when used after expiry.
- **Session:** a random 256-bit bearer token, valid for 60 minutes. One session
  exists at a time. The runner keeps only a digest, in memory.
- **Storage:** the page keeps the token in memory, never in cookies, URLs or web
  storage. Cookies are not isolated by port, so another local service could receive
  them.
- **Scope:** the literal `status:read`. Responses contain no workspace name or path.

The [stage 01 brief](../../prompts/01-secure-local-connection.md) defines the routes,
check order and limits.

## Threats and planned tests

The tests below are requirements for implementation; none exists yet.

| Threat | Mitigation | Planned test |
| --- | --- | --- |
| Malicious website | Exact Origin check before any credential work | `hostile origins receive no grant` |
| DNS rebinding | Exact Host authority, literal loopback bind | `hostile or duplicate Host is rejected` |
| CSRF | Bearer header and JSON content type force a preflight; no cookies | `simple cross-site requests are rejected` |
| Code guessing | About 50 bits, expiry, rotation after five failures | `five failures rotate the code` |
| Token theft | Memory only, no logging, 60-minute expiry, status-only scope | `token never reaches the DOM or web storage` |
| Replay after disconnect | Revocation deletes the session digest | `a revoked token no longer authorizes` |
| Abandoned pairing | Cancel aborts the request; an unused grant expires or is replaced | `a new pairing invalidates the previous token` |

## Outside the boundary

- Another local process can forge Host and Origin. It still needs the code or token,
  but it can force code rotation and so disrupt pairing.
- Any process serving port 5173 is treated as the OrbiGuild page. Check that the
  expected development server owns that port before entering a code.
- A process that occupies port 4320 first could receive a submitted code. The runner
  then fails to start; do not enter a code unless the runner printed it.
- A compromised OS user, browser, extension or privileged proxy is not defended
  against. Script injected into the page could use the token until it expires.

## Consequences

Reloading the page or restarting the runner requires pairing again. Port conflicts
fail closed. Chrome, Edge and Firefox behavior must be checked before completion,
because local-network access rules vary by browser.

A paired session is not permission to execute. Tasks, files, shell, Git, providers,
workspace grants and hosted pairing each need their own later design.
