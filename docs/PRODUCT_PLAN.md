# OrbiGuild product plan

Status: approved by the maintainer on 2027-01-01. It describes planned work, not
current features. It takes precedence over the [roadmap](ROADMAP.md) and
[product definition](PRODUCT.md) where they differ on stage order or theme.

## Vision

OrbiGuild turns separate AI agents into an organized team. The user runs a medieval
guild from the browser: recruits specialists, posts quests, approves risky actions
and watches real work. A Local Runner executes that work on the user's own machine.
Supabase is an optional backend, never a requirement.

The look is pixel art with an RPG guild atmosphere. The experience stays modern:
readable text, plain labels and full keyboard access.

## Guild vocabulary

Code, schemas and APIs keep the technical terms. Only the interface uses guild terms,
with the plain meaning shown wherever a decision or an error is involved.

| Interface | Technical term | Meaning |
| --- | --- | --- |
| Guild | workspace | The user's own space |
| Guild member | agent | A configured AI agent |
| Class | role | Specialization, such as Scribe for writing or Smith for code |
| Quest | task | Work with a goal and limits |
| Quest board | task list | Planned, active and finished work |
| Seal of approval | permission request | The user's decision on a risky action |
| Chronicle | run log | Redacted history of what actually happened |
| Guild hall | office | Visual view of real events |

## What changes from the current roadmap

- The neutral "interactive office" becomes the guild hall.
- Visual identity starts in stage 01 instead of waiting for stage 04.
- Roles and a quest board become explicit parts of the product.
- Local-first execution, SQLite by default, optional Supabase and all security
  boundaries stay as they are.

## Stages

Each stage gets its own detailed brief in `prompts/` and approval before code.

| Stage | User can | Main work | Done when |
| --- | --- | --- | --- |
| 01A Guild look | See an empty guild hall in the product's style | Theme, pixel art, responsive shell | The page is accessible and claims no activity |
| 01B Secure connection | Pair the page with the runner | [Existing brief](../prompts/01-secure-local-connection.md) | Status is readable; hostile requests are rejected |
| 02 Members and quests | Create members, assign classes, draft quests | SQLite, migrations, authenticated definition API | Data survives a restart; nothing can execute |
| 03 First real quest | Run one bounded task through one provider | Adapter, permissions, seals, cancellation, chronicle | A real task runs, and a denied action does not happen |
| 04 Living guild hall | Watch members react to real events | PixiJS scene plus an equivalent text view | The same events always give the same scene |
| 05 Optional Supabase | Sync selected metadata to their own project | Auth, RLS, consent | Two-user isolation tests pass; SQLite still works alone |
| 06 Organized team | Have several members work on one quest | Delegation, handoffs, shared limits | Every step is attributable, and cancelling stops them all |

Stages 01A and 01B are mostly independent, but both edit the web page. Merge 01A
first, then add the connection panel in the new style.

Hosted access and more providers come later, each with a separate design.

## Stage 01A in detail

**Goal:** replace the plain foundation page with an empty guild hall. No runner, data
or agent work is involved, and no runtime dependency is added.

**Files:** `apps/web/src/App.tsx`, `apps/web/src/styles.css`, new
`apps/web/src/GuildHall.tsx`, `apps/web/test/app.test.ts`, assets in
`apps/web/public/guild/`, and new `docs/VISUAL_STYLE.md`.

1. **Style guide.** Record the palette, a 16-pixel grid, integer scaling, type rules
   and asset provenance. Use a pixel font for short headings only and a readable font
   for everything else. Self-host fonts under an open license.
2. **Guild hall.** Draw an original static scene: hall, hearth, empty tables and a
   blank quest board. Show no characters, since no agents exist. The scene is
   decorative and hidden from assistive technology; the text carries the meaning.
3. **Page.** Keep the exact status **Foundation / No connected agents**. Add the text
   "Your guild hall is empty. No members have joined and no quests are running." Do
   not add disabled buttons or invented statistics.
4. **Tests.** Write these before the page changes: exact status text, landmarks, skip
   link, hidden decorative scene, and no quest or member controls.
5. **Verification.** Run `npm run check`. Inspect 375, 768 and 1280 pixel widths,
   keyboard focus, WCAG AA text contrast and reduced-motion behavior.

## Rules for every stage

- Animation and status reflect real events. Examples carry a visible
  **Demo / Simulated data** label under the [demo policy](DEMO_POLICY.md).
- Experience points, levels and rewards are excluded: they could misrepresent an
  agent's real ability. Adding them needs a separate decision.
- Permission prompts use plain language and name the exact action and target.
- Art is original or license-compatible, with its source recorded. Nothing comes from
  AgentNest.
- Only the runner handles execution and provider credentials.

## Main risks

| Risk | Response |
| --- | --- |
| Theme hides meaning | Plain labels beside guild terms in every decision |
| Art delays useful features | One static scene in 01A; animation waits for real events |
| An agent harms files | Workspace limits, per-action approval and cancellation in stage 03 |
| Scope grows too early | One provider and one member per quest until stage 06 |

## Decisions

1. This stage order, with 01A first, is approved.
2. [ADR 0002](adr/0002-local-pairing.md) is accepted for 01B.
3. Still open: choose the first provider before stage 03. Codex is the current candidate.
