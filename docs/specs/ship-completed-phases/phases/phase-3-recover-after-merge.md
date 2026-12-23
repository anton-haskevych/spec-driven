---
---

# Phase 3 · Remember which release shipped each phase

**Goal:** Read PRs in one place and keep every phase credited to the release that shipped it.

**Outcome:** the board tells which release shipped each phase, also after the next one. Moderate effort. Misattribution could hide work or ship it twice.

**Start with the [second release failure](../research/2026-12-20-wave-3-wait-and-resume.md).** Follow [contract 3](../technical.md), *Reading GitHub* and *Identity and transitions*.

**Files to touch** (relative to `skills/spec/tools/` unless otherwise specified)

- `pr/observe.ts` (new), `crew/wait-pr.ts`, `pr/{gh-lists,resolve}.ts`, `pr/checks/rollup.ts`, `pr/actions/{hold,merge}.ts`, `commands/pr/status.ts`
- `plan/{delivery-history,merge-proof,pr-sync,pr-sync-send,phase-stage}.ts`, `plan/docs/pr-doc.ts`, `crew/{read-landed-work,completion}.ts`
- `board/{pr-sync,pr-record,joined-activity,card-rows,flight-pr,attention}.ts`

## Implementation guidance

Follow [the hub decision](../ledger/decision-fit-the-hub.md). Build `observePrs` first, with the board's own row mapping, and move the held-PR check onto it.

Bind membership when a candidate is submitted. Resolve by repository, number, base, branch and head, for both `feat/<spec>` and `crew/<spec>-<sha>`. An ambiguous match needs a fresh lookup. Proof exists already for merges a phase waits for (`plan/merge-proof.ts`). Extend it to every phase a release carried. Protect historical PRs from stale sightings, from another PR at the same commit, and from a sighting of an archived number.

Project delivery by phase and covered tasks. Keep the old phase credited while its lane is reused. Avoid marking untouched work merged. The landed check gets one more reason to say yes and loses none. Handle old records without the new fields and keep unrelated data through read, replacement and archive. Cover the board's online writer as well as direct commands.

## Deliverables

The tasks are on the board: `phase tick ship-completed-phases 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Replay phases in lanes A, B, A, C, A across three releases. The original phase keeps its first PR throughout. Extend `plan-pr-sync.test.ts` and `pr-merge.git.test.ts`.

Three cases decide whether “landed” is right: a phase shipped by squash and read after a continuation, the same phase with a new task on the next branch, and a ship-alone phase merged by an older version with one task that has no commit.

Hand phase 3a the proof and the reader.
