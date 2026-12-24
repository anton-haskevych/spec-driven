# Phase 1: persona council on the plan (2026-12-23)

Scope: a third place a worker can run, threaded through the crew's rules, its hosts, every judge of claims, one hub column and the simulator. The
risk is a running phase that is given away, and any change for local workers. Council: Barbara Liskov (who owns which decision; coherence of the
whole use case, clean architecture, layers), SpaceX flight software (crashes, mixed versions; maintainability), Kent Beck (what the tests really
catch; clean code), Linus Torvalds (data structures, special cases; code smells).
Inputs: the recon and preflight notes beside this file, technical.md. Opinions only, nobody ran anything.

## Verdicts

| Question | Liskov | SpaceX | Beck | Linus |
|---|---|---|---|---|
| Whole design | fits, four corrections | fits, one change | ship, five corrections | fix, then build |
| Where the place is written | `cloud` on the row | the id's prefix | `cloud` on the row | `host: "claude-cloud"` |
| Who may say "left" | the row, not a host | the row | the row | the row, not a host |
| Shared release rule | yes, in `crew/rules` | yes, plus the real `claimantOf` | yes, another name | yes, another name |

## Adopted

| What changes in the plan and where | Why (reviewer and evidence) |
|---|---|
| `CloudFacts` from a host says only "working" or unread. `livenessOfWorker` adds from the row that it left or has not arrived yet, as it adds `claim` | Liskov, Linus. `KnownWorker` carries no row state, so a host can't know it. "Silence never ends it" then holds by type |
| A claim without a row gives a cloud worker with `state: "started"`, built in `claimantOf` from the id alone | SpaceX, Liskov, Beck, Linus. `ended` would free it, `starting` would make `givenUp` refuse for ever (`worker-life.ts:50`) |
| The simulator loops over claims with the real `claimantOf` and real rows: no skip, no cast, no fixed `crewGoesOn` | all four. `computer.ts:123-128` shares the rule and none of its inputs |
| Two cases through the real tick (`ended-claims.test.ts`): a cloud claim stays with its row and without it, and `crew give-up` frees it | SpaceX, Beck, Liskov. The simulator asks its fake host directly, so `hostId` and `hostIn` never run there |
| The boundary test also refuses `hosts[x.host]`. One accessor goes through `hostKey`. `arriving-worker.ts:131` uses it | SpaceX, Liskov. It compiles with a third key and picks local Claude |
| `crew/move/` is left out of that test instead of rewriting its readers (replaces preflight amendment 9) | SpaceX. Files from before 2.102 hold no cloud worker |
| `fullCrew` takes the work, not its kind. One predicate says who takes a slot: `admit`, `freeSlots`, `fullCrew`, `crew-board.ts`, `preview-crew.ts`, `tick-crew.ts` | Beck, Liskov, Linus. `actions/tick.ts:66` asks it before `admit`, so a full crew would drop a cloud start there |
| The rule is `crew/rules/claim-holder.ts` and returns the facts that `releaseOfEnded` takes, so nobody passes made-up ones | Beck, Linus, Liskov. `settle-ended.ts:58` passes `liveness: ended` for a worker that was given up |
| "Took its claim" is written on the fake session. Who left edits is known in `checks.ts` and in `calm.ts` | Beck. Otherwise the check vouches for itself, and `calm.ts:32` excuses a crew's claim that is stuck |
| `cloud` goes into the "every field" row of `crew-store.test.ts` | Beck. Left out of `KEPT_AS_TEXT` it would come back as a string |
| A cloud worker whose start is on its way is "just starting", not silent | Linus. It has its session from admission, and `watch-crew.ts:70` reads a session as "has arrived" |
| Stories: a silent cloud worker, all six slots busy beside it, one that left with its claim, one without its row | Beck, Linus |

## Not adopted, and why

- **`Worker.host: "claude-cloud"`** (Linus). It is the option `design.md` → *Decisions* turned down, and phases 3 to 7 build on `cloud`. What it buys, that a forgotten
  comparison can't take a cloud row for a local one, comes from `hostKey` and the boundary test, which now refuses all three shapes.
- **`hostKey` reads the id's prefix** (SpaceX). His case, a claim without a row, is settled in `claimantOf`, the one place that turns an id into a worker. Everywhere else a
  start has `cloud` before it has an id, so counting would need the other fact anyway.
- **No `cloud: true` in `admit`, the caller builds id and branch** (Linus). Then two callers (`crew launch`, a crew that fills by itself in phase 7) own the invariant that the id is one from admission on.
- **`CloudRun` → `CloudPlace`** (Liskov). It holds the branch, the base and what was carried, which is a run. **`cloud.closing` → `ending`**: phase 4a's call, noted there by its reader.
- **Leave `blindness` and `crew-commands.ts:36` alone** (Linus). They compare with "claude" today, so the boundary test needs them changed either way.
- **Cloud workers in the random orders**: phase 4 (task 4.1). Beck agrees.

## Added while the council sat: task 1.8

The order from CI seed 616752778 was traced step by step. A person's session takes phase 1 of beta from a crew's worker. It gets the claim, and its process dies
before the rows change. The old worker finishes its talk, so its row ends by itself. Then the overseer writes to it with `--resume`: `wokenUp` gives it slot, folder and
target again, and `changeWorker` (`worker-life.ts:22`) looks at rows and at a claim that is being released, never at a claim somebody else holds. The crew's rule is wrong,
not the model of the person. `admit` and `enroll` ask `claimedBy` already. Whoever returns has to be asked the same, in `changeWorker` and in `cameBack`.
