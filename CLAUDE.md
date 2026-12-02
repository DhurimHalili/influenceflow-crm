# Working rules for this repository

These are standing instructions from the owner (Dhurim). Follow them in every session.

## Releasing — publish only when the owner says "push"
- **Nothing leaves this machine until the owner says "push"**: no `git commit`, no `git push`, no pull request, no merge, no GitHub Pages deploy, no hosted migration or function deploy, no GitHub release or repo setting change.
- Work is finished when it is verified locally (see Quality bar and The finish check), not when it is merged. Say what is ready and wait.
- Allowed while working: local builds, tests, lint, `web/scripts/uicheck.cjs`, and hosted-function smoke tests that change no data.
- When the owner says **"push"**, run the whole release in one pass without asking again:
  1. Pull the latest `main`. If the branch's previous pull request was merged, restart the branch from `main`.
  2. Commit, push the branch, open the pull request, merge it into `main` (merging deploys the live site through the GitHub Pages workflow).
  3. Apply new database migrations from `supabase/migrations/` (additive, idempotent) to the hosted Supabase project.
  4. Deploy changed edge functions in `supabase/functions/` (`SUPABASE_ACCESS_TOKEN=sbp_<40 zeros> npx supabase functions deploy <name> --project-ref sqofkahywzjpkgtzvoaz --use-api --no-verify-jwt`; the real token is injected by the session proxy). Deploy `_shared/` with every function that imports it.
  5. Verify the Pages run and the live site.
- Before starting new work, pull the latest `main`.

## Quality bar
- Every change must work on **phone (≈390px), tablet (≈820px) and desktop** — check all three, not just desktop.
- No regressions: run `npm run build` (includes `tsc -b`) and `npx oxlint` in `web/` before pushing.
- **Security is non-negotiable**: RLS on every table, server-only secrets, escape anything rendered as HTML, validate input at the edge, never trust client-provided ids for authorization.
- Design: see **Craft standard** below — never generic, never the minimum.
- The app must never lose a user's work: unsaved edits survive reloads, updates and offline periods.

## Efficiency — data transfer and real fixes (owner's rule)
The project runs on Supabase's free plan (egress 5.5 GB / month; Nov 2026 hit 12.3 GB and nearly got the project restricted). Every change must be efficient, not just correct:
- **Before adding or changing anything that reads data** (app loads, polling, edge functions, cron jobs, Gmail push handlers): estimate how often it runs × how much it reads. A whole-table or whole-list read inside a per-minute / per-push / per-row path is not allowed — read only what changed, only the columns needed, gate slow upkeep on a clock (`upkeepDue`) or on "something new arrived", and cache within a run.
- **Check the real numbers when it matters**: after touching sync, cron, Autopilot, Match or loading code, look at the edge logs (requests per path / `request.search`, via the Supabase logs) and, when in doubt, ask the owner for the Usage page's daily egress bar. Target: well under ~150 MB egress a day.
- **No duct tape.** Fix the cause, not the symptom: no retries that hide a loop, no extra polling to paper over a missing event, no second code path that does the same thing. If a fix needs a workaround, say so and do the proper fix.
- Never re-download files, whole workspaces or video lists to "be safe"; never add a timer that pulls whole tables.

## Craft standard — a sensitive CRM, not a demo

This product holds real relationships, negotiated money, contracts and personal data. "Works" is the floor, not the bar. Every change ships at the level below, or it doesn't ship.

**Design like the screen matters**
- Compose every screen deliberately: hierarchy, spacing, type scale, alignment, one obvious primary action. If it reads as a default component library, it isn't done.
- Reuse the existing patterns and tokens across all six themes (including dark and sauce). A new pattern needs a reason; novelty is not a feature. No one-off colors, no unstyled native controls.
- Design the full state matrix, not the happy path: first run, empty, loading, slow, offline, error, permission-denied, 1 record, 10,000 records, 200-character names, missing avatars, long amounts, phone width.
- Motion is quiet and purposeful (≈150 ms, ease-out) and respects `prefers-reduced-motion`.
- Copy is interface, not filler: specific, sentence case, says what happened and what to do next. No "Oops", "Something went wrong", "Lorem ipsum" or placeholder labels in shipped UI.

**Build the whole job**
- Done means the real task works end to end — undo, retry, cancel, edit, bulk actions, keyboard flow, and what happens after a reload.
- If you can't describe the flow in three sentences, it isn't designed yet.
- No dead ends: every button works or is removed. No fake toggles, inert tabs or "coming soon" in production.
- One excellent flow beats three half-made ones. Simplicity is the constraint: progressive disclosure, smart defaults, the common path first, advanced controls behind "More".
- Anticipate the next click: show the number they need, prefill what can be inferred, remember the last choice, never ask twice for data the app already has.
- Empty states point to the next action; errors explain the fix; success is visible without a modal.

**Creativity without clutter**
- Be inventive where it removes work: a sharper summary, a better shortcut, a calmer inbox, one screen that replaces a wizard. Never add a tab, badge, setting or panel unless it earns its place.
- Every new control must be worth its pixels. If removing it loses nothing, remove it.
- The product should feel deep when the user needs it and quiet when they don't. When in doubt, choose the simpler surface and the more considered interaction.

**Sensitive-data precision**
- Money, dates, statuses and contract terms are exact: no floating-point currency drift, no timezone surprises, no silent truncation.
- Never silently drop, overwrite or reorder a record. Optimistic UI rolls back visibly on failure; destructive actions get a real confirmation and undo where the data allows it.
- Personal data stays behind RLS and least privilege. Never log emails, tokens, prices or contract text. Never widen access to make a screen easier.
- A blocked sync is shown, not hidden. The user always knows if their last change is saved, syncing or failed.

**Layout proof — NON-NEGOTIABLE (owner, Nov 30 2026: "make this a rule so I never tell you this again")**
A day-count pill sat on top of a stage card on the live Reports page. That must never ship again. Before ANY UI change is pushed:
- Run `web/scripts/uicheck.cjs` (fake backend, see its header) on every screen the change touches, at **390, 768, 820, 1024, 1280, 1440, 1540 and 1920 px**, in **all six themes** for new components. Every `CHECK` line must be `clean`: no overlapping text or icons, no word split across lines, no clipped text, nothing outside its card, no two buttons with the same words in one group. A hit that is on purpose (an avatar stack, an icon inside a field) must be shown to be on purpose, never ignored. When the checker misses a kind of bug, teach it that bug first.
- Then LOOK at an element screenshot of each new component at phone, tablet, laptop and wide desktop (`el` targets), with edge data: 0, 1 and 4-digit counts, long names, long reasons, empty states. Ask: is anything cramped, orphaned (a lone tile on its own row), truncated with "…" where the words matter, or duplicated? Fix it before moving on.
- Never place a label with `position: absolute` across a gap between cards; give it its own column or row. Layouts that depend on the width of their panel use container queries (`container-type: inline-size`), not just the window width.
- Say what you checked (widths, themes, screens) in the pull request.

**The finish check — all must be true before pushing**
- Phone ≈390 px, tablet ≈820 px and desktop checked by hand: no horizontal scroll, no clipped controls, no hover-only actions.
- All six themes checked (agency, light, dark, honey, ocean, sauce); contrast ≥ WCAG AA; visible focus; full keyboard path; labels on icon-only buttons.
- Reload mid-edit, go offline, return, double-submit: nothing lost, nothing duplicated.
- `npm run build` and `npx oxlint` pass; relevant `node --experimental-strip-types` tests pass; console clean.
- Click every control and read the copy aloud. If a screen feels generic or a flow feels like the minimum, redesign it before shipping.

This standard overrides convenience and speed. Do the harder, more considered version.

## Product notes — read before you touch an area
The detailed rules for each part of the product live in `docs/product/`. They are binding, not background: read the file for the area you are changing first, and update it in the same change when behaviour changes. `docs/product/` is excluded from the Pages site.

| Area | File |
|---|---|
| Gmail sync, inbound, scheduled sends, bounces, mail that left Gmail | `docs/product/gmail-sync.md` |
| Follow-up engine, threads, replies, said no, email button, reply template | `docs/product/followups.md` |
| Autopilot, night fill, goal ramp, mailbox limits and guard | `docs/product/autopilot.md` |
| Prices, negotiation, deal terms, invoices | `docs/product/prices.md` |
| Dashboard, reports, weekly report + backup, mailbox scoping, weekends | `docs/product/dashboard-reports.md` |
| AI providers, member keys, key rings, Gemini spend and privacy | `docs/product/ai.md` |
| Creators, YouTube stats, niches, criteria, channels, quick fill | `docs/product/creators-youtube.md` |
| Match: deal reading, captions, listening, topics, markets, loading | `docs/product/match.md` |
| Brands: people finder, stages, replies, company facts, tiers | `docs/product/brands.md` |
| Access, members, sync safety, data transfer, UI shell, Supabase home, private front door | `docs/product/platform.md` |

Rules that apply everywhere (short form; details in the files above):
- Server code imports app libs directly (`../../../web/src/lib/*.ts`) with explicit `.ts` imports, `import type` for types and no npm packages.
- Any new table needs RLS plus the RESTRICTIVE `approved_members_only` policy, and every policy calls `(select auth.uid())`.
- Any new per-member server path runs inside `asMember`; any new Gemini call goes through `spendGate` + `noteSpend`.
- Never write whole `preferences` from the app (merge via `merge_preferences`); deletes are explicit, never inferred.
- Moving to a new Supabase project: always follow `.claude/skills/supabase-migration/SKILL.md`.
