---
date: 2026-12-29
wave: 1
lens: implementation
slug: how-plan-changes-are-saved
brief: product-brief.md
---

# Recon Wave 1 — How plan changes are saved

*Source of record — do not edit. The report of one read-only explorer, whole. What was checked afterwards is in the synthesis of this wave.*

Read-only pass. I ran no tests and no `spec.ts`. Paths are relative to `skills/spec/tools/`. **V** means read in code; **I** means inferred.

### Five things that most affect the spec

1. **A claim check is missing from path (a) (V for the code, I for the outcome).** The queued planners see only the board view, and I found no claim or assignment check in `plan/ops`. A revision queued as it stands could land minutes later on a phase somebody has since claimed.
2. **"Teammate changed it first" is detected only where the intent carries a baseline (V).** Those are task `ifText`, tick evidence, note `basedOn`, field `expected`, and `ifVersion` on answers and cards. `setWork` saves only `{spec, phase, fields}` (`plan/plan-intents.ts`), so it silently overwrites.
3. **A change that is waiting is silent (V).** `noteWaiting` records a bookkeeping entry, not an event. Only dropped changes produce `change-dropped` news.
4. **Old senders can overtake and strand a new kind (V, details below).**
5. **The planner runs inside the hub's write transaction (V).** It must be synchronous with no Git or file scans (`record/save-change.ts:44-63`, `hub/change.ts` `write()`, `BEGIN IMMEDIATE`, 5 s busy timeout). `prepareRevision` today does both.

### How a new kind joins path (a)

1. **Intent and strict reader.** Add a row to `PLAN_INTENTS` (`plan/plan-intents.ts`), or an entry in `changePlanners` (`plan/intents.ts:58`). The reader must round-trip exactly (`isDeepStrictEqual`).
2. **Pure planner.** It is `view => {ops} | {refused, waits?, final?} | {unchanged}` (`record/write.ts`). It runs at save, on every hub read (`record/with-unsent.ts`) and again at send (`record/next-group.ts`).
3. **Save.** Use `saveRecordChange` (`plan/record-send.ts`). `recordPlanCommand` (`plan/record-plan.ts`) is the model: dry run, save, start the sender.
4. **Stay within 50 ops.** `MAX_OPS` is in `record/plan-writes.ts:21`, and save, view and send all use the default. The revision uses `maxOps: 500`, and no per-kind override exists on path (a).
5. **Put `spec` (and `phase`) in args.** Ordering (`specOf`), release and close waits (`aboutSpec`, `madeBy` in `plan/send-first.ts`) and the dropped-change news read them. A revision's extra `also` specs would be invisible to these.
6. **Choose what is kept when dropped.** The list is hard-coded at `sync/send.ts:108-109`. Anything not listed, and not `recover`, is deleted with only a news line.
7. **Add it to the unknown-command retry list** at `record/unsent.ts:75`.
8. **Version it.** Pass `saving.needsWriter` and raise `WRITER` in `hub/schema.ts` (now 8).
9. **Optional sender hooks** (`SendPorts`, `sync/sender-ports.ts`):
   - `dependency` orders changes.
   - `complete` adds file changes or returns `{wait}` (`cards/delivery.ts`).
   - `bring` requires a commit to be on the remote first (`sync/tick-commit.ts`).

**Reusable for files plus board:** `bring` and `complete` already gate a board change on something published. A tick's commit is pushed first and held under `refs/spec-held/…` while it waits.

### What happens on path (a) at send

- **Origin moved (V).** The sender refreshes, replans every change on the confirmed board, makes one commit per change with a `Spec-Change: <marker>` trailer and pushes once with a lease. A refused push retries 3 times (`send.ts:45-57`).
- **Lost reply (V).** The next fetch finds the marker and removes the row (`record/confirmed.ts:101`).
- **Can no longer apply (V).** The planner refuses, so the change is dropped. Kept kinds are copied to `displaced_changes` (`record/displaced.ts`).
  - If an earlier change of the same spec is still held and the refusal is not `final`, it waits instead (`next-group.ts:76`).
  - Unreadable args give `recover`, so the change is displaced.
- **Push denied (V).** The change keeps `deniedAt` and is skipped until the board tip changes.
- **How the session learns (V).** A `change-dropped` event is addressed to the actor's session. It arrives through:
  - hook news (`sessions/news.ts`, `hooks/after-step.ts`, `hooks/codex.ts`), which requires a registered listener;
  - the next board write (`plan/write-notice.ts`), `context` and `record status`;
  - for a closed session, whoever works there next (`sessions/dropped-changes.ts`).
- **Delivery timing (V).** There is a 10 s gap between pushes and a 60 s retry, and the sender gives up after 30 failures (`sync/sender.ts`).

### Path (b): commands that write to origin while the caller waits

**Board record (`writeRecord`):**

| Command | Where |
|---|---|
| `plan apply` | `commands/plan.ts:94` |
| `plan revise --apply` | `plan/revision/save.ts:86` |
| `join` (including from a tree) | `commands/join.ts:77`, `join-from-tree.ts:31` |
| `card add`, `card import`, `card load` | `commands/card/land.ts:34` |
| `session register`; `session end` when nothing waits | `commands/session.ts:65`, `:87` |
| `record export --unjoin` | `commands/record-export.ts:50` |
| `pr open`, `pr merge`, `pr status` (PR facts) | `plan/pr-sync-send.ts:32,37` |
| `crew start` cutting a spec branch, and resumed starts | `commands/crew/spec-branch.ts:63,89` |
| `crew release`, release advancing, sealed-release opening | `plan/write-release.ts` |
| `crew continue` | `commands/crew/continue.ts:139,160,172` |
| `spec-status` (card coverage) | `plan/published-coverage.ts:26` |

- **Hidden path (b) inside path (a) (V).** `upgradeIfBehind` (`plan/upgrade-send.ts:25`) writes to origin before a tick, note or field write when the spec's layout is old.
- **Unjoined specs.** `owner`, `spec-status` and `focus` push to the default branch (`core/land-spec-field.ts`, `focus/land.ts`). On joined specs they are queued.
- **Other direct pushes.** `claim take` and `claim release` (claim refs), and `publish-docs`, `merge-back --push`, `push`, `resolve-docs` and `ship` (branches).
- **Background, nobody waiting.** PR sync, merge proofs, live-policy publishing, upkeep and session-end removal.

**`plan apply` in detail (V):** it needs a fetched default branch and compares the spec folder with it, writes the board, then writes `progress.md` locally, then runs a full `observePlans` for readiness. A lost reply is checked with `fetchTip`. It is never queued. The readiness pass is probably much of its 83 s (I, not traced).

### Temporary claims (`claims/revision-claim.ts`)

**What they are (V).** One claim ref per affected phase, pushed in the same `--atomic` push as the board (and branch) with an expected value of "absent" or the old marker's SHA (`publish/revision.ts:41-56`). They never exist before the revision lands. They are deleted right after, and a leftover is recognised (`publishedRevision`, `claims/claim.ts:33`) and replaced by the next claimant (`claims/take-claim.ts:70-73`).

So they are a compare-and-swap on claim refs. The board lease does not cover those, because they are different refs.

| Race | Claim refs | Also covered by |
|---|---|---|
| Phase already claimed or worked at preview or apply | Not needed | `plan/revision/preview.ts:86-88` refuses "assigned work" from origin claims, local execute workers and local known claims (`assignments.ts`) |
| Claim lands between that check and the push | The push fails: "Work assigned during publication" | Nothing |
| Claim lands after the revision | The claimant replaces the marker | The claimant rereads the work: `startHold` with `selected` (`plan/release-request.ts:69-77`), from `crew/claim-for-worker.ts` and fresh takes in `commands/take-claim.ts` |

- **One computer and two (V).** Both rely on the same origin compare-and-swap. The revision takes no hub lock or hub claim. Local workers and local claims only feed the pre-check.
- **With delayed delivery (I).** The third row's recheck reads origin, which would not have the revision yet. So dropping the claims leaves rows two and three open for the whole delay.
- **Constraint from the earlier review (V, `overseer-recovery/ledger/decision-revision-identity.md`).** "A pre-publication marker would need a different recovery rule because its presence could mean work is still in progress." Older clients treat an unrecognised claim as occupied.

### Why files and board go in one push

**When files are involved (V, `preview.ts:107`).** Either a spec lives on files, or a phase is added. For a board spec this is only the new phase's guidance file.

**Why (V).**
- The receipt `lastRevision = key:docsCommit` (`record-ops.ts`, `receipt.ts`) proves both halves.
- `reconcile` requires one single-parent `plan revision <key>` commit on the reviewed head, with matching blobs (`publish/revision.ts:77-101`).
- The history is commit `92421bfe1` (#185) and finding 7 of `overseer-recovery/reviews/2026-12-28-recovery-and-delivery.md`.

**If they arrive apart.**
- **File first:** a new preview fails with "Competing guidance" (`files.ts:21`) (V).
- **Board first:** other checkouts see a phase whose `file` is missing, and a later revision of it throws "Missing guidance" (`files.ts:25`) (V). Workers there lack the instructions (I).
- **Counter-precedent (V).** `plan apply` and queued `phase add` already let the board land before the files. `writeProse` writes the template locally and asks the agent to commit it (`record-plan.ts`).

**Hooks (V).** Hooks run only when documents are in the push (`hooks: !!docs`), and the claim refs then pay the LFS cost per ref. `fast-and-reliable-workflow/design.md:43` rejected running a slow hooked push inside the board sender, because board and claim traffic must keep moving.

**Recorded reasons for staying direct elsewhere:**
- Release holds count only once the remote has them (`fast-spec-operations/technical.md:216`).
- `card add` quotes numbers at once (`card/land.ts:16`).
- A new plan is never queued (`commands/plan.ts`, ledger).

### Older plugin versions

- **A higher `min_writer` stops everything (V).** `connect()` runs `refuseOldPlugin` (`hub/open.ts:49`), so older sessions on that Mac cannot even read the hub. `olderThanHub` (`:110`) stops file writes through `writeRefusal`, `guardedWrite` and `dispatchGuarded`. It is per Mac, not per team.
- **Without `needsWriter`, an unknown kind behaves like this on an old version:**
  - Its views ignore the change (`with-unsent.ts`).
  - Its sender marks it "this version doesn't know it" and **still sends later changes**, unless one is refused or has a declared `dependency`. Unknown changes hold no paths (V, `next-group.ts:54-58,109-119`).
  - The row records the tip it was judged on. `isLeftToSend` then ignores it until the board moves, unless its kind is in the list at `unsent.ts:75`. A newer sender may therefore not start for it (V, I for the timing). `cards/intents.ts` `commandForCard` shows an existing workaround for the ordering.
- **New fields on an existing kind (V).** An old reader fails the exact round-trip and **displaces** the change.
- **New persisted board data (I).** That needs the board-layout gate (`record/layout.ts`); see the work-kinds ledger entry below.

### Computer stops between save and send

- **Kept (V).** The row is in SQLite with `synchronous=FULL`. A damaged hub copies `unsent` across.
- **Not restarted on its own (V).** I found no launchd or timer. A sender restarts only when a later command looks with writes, saves, claims or ends a session (`sync/keep-current.ts:163`, `takeSendingWhenLeft`). After a reboot, nothing is sent until then.
- **Outside the database (V).** New phase files are uncommitted working-tree files, and an unpushed tick's commit exists only in that clone.
- **At risk (I).** A deleted clone, or a cloud VM destroyed with its own hub before sending.

### Ledger lessons that apply

In `docs/specs/_ledger/`:
- **`gotcha-old-senders-discard-refused-ticks`:** an old sender can delete evidence, so exercise it with its own hub.
- **`gotcha-a-registered-plan-runner-is-queueable`:** the rule holds, but its names are stale (`PLAN_RUNNERS`, `record/outbox.ts`, `sendIntent` are gone).
- **`gotcha-bun-side-effect-cycles`** and **`principle-verify-is-the-gate`:** apply to any new wiring.
- **`gotcha-claim-take-refuses-when-another-tree-holds-the-same-ticks`** and **`gotcha-publish-docs-skips-deleted-files`:** apply if claim or publication behaviour changes.

In `fast-spec-operations/ledger/`:
- **`principle-confirmed-and-unsent-stay-apart`**
- **`gotcha-a-release-can-overtake-its-own-changes`**
- **`gotcha-a-held-tick-changes-what-people-see`:** direct writes must compare against `plans.published ?? plans`.
- **`gotcha-min-writer-has-to-be-stored`:** raising the constant alone stops nobody.
- **`gotcha-a-push-without-hooks-leaves-lfs-files-behind`:** relevant to "drop the LFS hook".

In `overseer-recovery/ledger/`:
- **`decision-revision-identity`**
- **`gotcha-denied-claims`**
- **`gotcha-confirmed-delivery`**
