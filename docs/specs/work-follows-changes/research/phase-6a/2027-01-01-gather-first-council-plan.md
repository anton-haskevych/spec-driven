# Phase 6a: persona council on the plan (2027-01-01)

Scope: two background writers that gather once and then plan synchronously, with their races and tests. Council: John Ousterhout (boundaries of a small shared helper), Kyle Kingsbury (stale reads and recovery), Kent Beck (the test decides whether the cost can come back). Standing questions: layers, clean architecture and coherence — Ousterhout. Maintainability — Kingsbury. Smells and clean code — Beck.
Inputs: the recon and preflight notes beside this file. Opinions only. Ousterhout opened the proposal before finishing the source, so that sketch wasn't independent.

## Verdicts

| Question | Ousterhout | Kingsbury | Beck |
|---|---|---|---|
| Gather, then a synchronous plan | fits | fits | fits |
| `plan/heard-since.ts` | split | split | split |
| `authorized()` in each try | take Git out | take Git out | take Git out |
| First test | too narrow | too narrow | too narrow |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| No `plan/heard-since.ts`. "Has main moved" is one pure question in `mainline/`, and the callers pass how they hear main. Claims are upkeep's alone, in `upkeep-holders.ts` | All three. Only upkeep asks about claims, `--finish` needs only main. The sender holds its hub already (`published-specs.ts:38`), and `spec-status` has only Git |
| Each try asks only whether the turn is still held: lease and `olderThanHub`. Whose project this is gets asked before the write and again around the file publication | All three. `upkeep-main.ts:19-20` starts Git. `record/ref.ts` guards the destination |
| Upkeep takes the hub's main as its baseline after the scan, right before the second pin | Ousterhout. A round that stores an older main during the scan would look like a move |
| The coverage asks "moved?" before it decides anything, and gathers again through `retryRaces` | Beck: old "done" documents would answer `unchanged`. Kingsbury: a late round must not use up the only repeat |
| One `chosen` value instead of four variables changed from inside the plan. The report is made after the write, so a refusal has only its reason | Beck. Replaces amendment 3 |
| The race test notes every call, sync and async, and expects none between the first push and the end, and some before it. It uses a spec with only a prep folder | All three. A joined plan also runs `fileEdits`, which scans again |
| The claim test uses a claim of another computer | Beck, Kingsbury. `claimsHere` would drop it |
| Main moves during the coverage's own push, and the card has the new title. An older main that arrives late doesn't stop it | Beck, Kingsbury |
| The opt-out row of `board-upkeep.test.ts:175` gets a real new main. One case where origin moves during the scan | Beck. Nothing would notice if the second pin went |

## Not adopted, and why

- **Note a landing of this computer's own on main in the hub** (Kingsbury) — `spec-status` can land a new main during upkeep's retries, and the hub hears of it with the next round. Real, but seconds wide. It needs a second writer or a new column. Stated in `technical.md`.
- **A lease of a few minutes after a refusal** (Kingsbury) — a refusal with an empty report gives the lease back today (`upkeep-main.ts:28`), and only one upkeep runs at a time. It costs a scan per refused run, and needs main to move in the seconds of a write. Not worth a second length for one lease name (`gotcha-one-lease-name-has-one-length`).
- **Give the lease back after five lost races** (Ousterhout, Kingsbury) — stays at up to an hour, as today. Trying again at once is what a busy board needs least.
- **Pass hub and project to both writers** (Ousterhout, Kingsbury) — they get functions instead, because `spec-status` has no open hub. The project is found once either way.
- **A separate test of the real `holdsTurn`** (Ousterhout) — it is two hub reads in an entry file. Phase 8's check covers Git in plans.

## Forks for you

None.
