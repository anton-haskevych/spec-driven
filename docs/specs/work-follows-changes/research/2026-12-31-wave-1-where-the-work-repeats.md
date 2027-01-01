---
date: 2026-12-31
wave: 1
lens: implementation
slug: where-the-work-repeats
brief: product-brief.md
---

# Recon Wave 1 — where the work repeats

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths are relative to `skills/spec/tools/`. Four read-only explorers. Items under *Verified* were opened in the code or measured by the lead. Items under *Reported* come from one explorer and were not reopened.

## Verified

**Measured on the CRM board, 2026-12-31, 2.140.1, quiet Mac (load about 10), full clone with a commit graph**

| What | Result |
|---|---|
| One whole settle with nothing to do | 141 Git processes, 2.28 s |
| Of these: `merge-base` and `diff` | 126 |
| The comparison of PRs alone | 20 Git processes, 0.36 s |
| `list --local` | 41 Git processes, 2.86 s |
| Release candidates | 188 phases, 56 distinct merges, 56 open plans |
| Release checks stored | 211, of which 117 settled and 79 "awaiting manual release" |
| Half-minute windows in 24 hours with a change of the board, a PR or main | 310 of 2,880 |
| Specs in one window with a board change | 1.09 on average, 31 at most, of 156 |

The Git trace counts local Git only, not `gh`. The seed's "20 processes" left out the release half.

**The seam**
- A settle starts when `prs_at` advanced (`sync/keep-current.ts:155`), and `storePulls` always advances it, also when GitHub said nothing new (`pr/seen-pulls.ts:86`).
- `storePulls` compares each PR with what it knew (`:78-84`) and then drops which ones changed: it returns nothing, and `pr-changed` carries only a text.
- `recordSeenPrs` goes through every spec (`plan/record-seen-prs.ts:25,45`).
- `releasePolicy` asks for the changed paths of every distinct merge before anything says which are due (`sync/settle-live.ts:36`). `paths` is an ancestry check and a `diff` (`sync/live-policy.ts:45`). This is most of the 126. The paths of a merge commit never change, and `release_checks` already has a `files` column for the PR's files.
- `board/load.ts:190` makes the same comparison on every board load, with evidence of its own.

**Work inside the retry**
- `writeRecord` runs its plan again at each of five tries (`record/write.ts:62-72`).
- Without `snapshot`, every document it opens is one Git process (`record/view.ts:82-99`). The merge proofs and PR sightings don't ask for the snapshot.
- `boardUpkeep` reads main, all worktrees and the claims inside the retry (`plan/board-upkeep.ts:47-65`). `coverPublishedSpec` pins main and reads its documents there (`plan/published-coverage.ts:26`). `publishLive` runs `ls-remote` there (`sync/publish-live.ts:29`).

**Failures nobody sees**
- `release_problem` is written and read into `Freshness`, and only a test uses it. It is dropped when `prs_at` moved meanwhile (`sync/keep-current.ts:170`).
- `recordSeenPrs` returns silently after a failed write (`plan/record-seen-prs.ts:36-39`).

**Versions**
- A process of 2.140.0 was still running beside 2.140.1. It knows nothing of the settle lease.

## Reported

- What the full recheck repairs today: a crashed settle, a failed write, an older plugin that recorded a merge without proof, a commit that arrives later, a late tick, a new wait in another spec, a spec that was claimed or had unsent changes, a release that settles with time, and a changed release policy on main. No mark of unfinished work exists.
- A subset can limit the specs whose merges are proven, but not the specs searched for waiters (`plan/merge-proof.ts:86-92`).
- `at` is both the stamp and the clock. `observeReleases` does nothing for an `at` it has seen (`sync/release-observe.ts:57`), and the ten-minute rule for a merge without workflow runs counts with it (`plan/live-rules.ts:16`). If `prs_at` stopped moving on empty answers, releases would stop settling.
- Board changes carry spec and phase, and each document has a content hash. Events are pruned after 14 days, and a whole reload names no spec.
- Every start of a settle opens the hub and asks Git before it finds the lease taken.
- The settle lease lasts 30 minutes, is not renewed and stops nobody. Local Git has no time limit except `status`, and calls are synchronous, so a timer inside the process can't fire during one.
- The coordinator exists only while a crew runs. Otherwise prompts, commands, the page and PR waits start all background work.
- The crew tick is the one background process with a limit (5 minutes, `commands/crew/background-ticks.ts:81`).
- `recordSeenPrs`, `unrecordedPrs`, `gitMergeEvidence` with its memo and the real settle port have no test.

## Reuse

| Need | What exists |
|---|---|
| Work that survives a crash | The row and the sender's turn saved in one transaction (`record/save-change.ts:86`, `record/sending-turn.ts`) |
| Try a held row only when something moved | `judged_tip` (`record/unsent.ts:90`) |
| Asked and done per item | `phase_folders.asked_at`, `done_at` |
| Facts kept per commit | `release_checks`, and `folders.merge_base` with its two commits |
| Functions that take a part | `seenPrDocs`, `mergeProofPlan`, `prSyncPlan`, `observeReleases`, `publishLive(…, only)` |
| All documents in two processes | `readRecordSnapshot` |
| History of many commits at once | `workspaces/history.ts` (`headsOnMain`, private `parentsIn` and `reachable`) |
| Counting Git questions in a test | `tests/many-folders.ts` (`during`), `tests/simulator/one-search.test.ts` |
| Telling somebody that background work stopped | `upkeep-result` events (`plan/upkeep-notice.ts`), `callOverseer` after two failures |

**To build:** a mark per spec that is due, which PRs changed out of `storePulls`, the way from a PR to its spec and from a producer to its waiters, a version of the proof rules, a time limit for a whole job, a failure somebody sees, and a counted test of a settle with a backlog.

## Traps
- A stored "no" between two commits is wrong in a shallow clone, and the hub is shared by all clones of a project. "Unknown" must never become "not merged".
- `addsNoCode` compares with main as it is now. Its "no" can become "yes" (`plan/merge-proof.ts:149`).
- Prove a merge before a newer PR replaces the document (`ship-completed-phases`, `principle-ask-the-phase-not-the-group`).
- One lease name has one length (`gotcha-one-lease-name-has-one-length`).
- A planner imports no Git, files or hub (`gotcha-planners-are-loaded-by-every-reader`).
- A hub with an empty table after damage doesn't mean that nothing is due (`gotcha-a-new-hub-knows-no-project`).
- Counts fit the gates, durations don't (`_playbook/gates.md`: "Don't add timings").
- On 2026-12-29 Anton cut "a machine limit for background Git". That was a limit on how much Git runs on the computer. The brief he approved on 2026-12-31 asks for something else: one job that takes too long stops. Keep them apart.

## Neighbors
All specs that touch these files are finished. `related`: local-first-commands (the hub and the sync), fast-spec-operations (sender, settle start), ship-completed-phases (merge proof), work-kinds (release settling). Nothing owns a part of this change.

## Still open
Nothing that would force a guess. For create to decide: how time-dependent work (release runs, the ten-minute rule) gets its turn, and how often a slow full recheck still runs as a safety net.
