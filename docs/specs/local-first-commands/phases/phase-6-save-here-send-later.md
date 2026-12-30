---
work: code
code: true
---

# Phase 6 — Plan changes save here first

**Goal:** A plan change is saved in the hub, returns at once and is delivered in the background. Nothing gets lost or applied twice.

**Outcome:** Changing a plan takes under a second instead of minutes. The team sees it within minutes.

**Files to touch:**
- `skills/spec/tools/plan/revision/{steps,saved-revision,save-here}.ts` (new) and the rest of the folder
- `skills/spec/tools/plan/record-plan.ts`
- `skills/spec/tools/plan/replaced-rules.ts` (new)
- `bunfig.toml`, the public entries of `plan/revision`
- `skills/spec/tools/plan/intents.ts`
- `skills/spec/tools/record/{save-change,next-group,unsent,plan-writes}.ts`
- `skills/spec/tools/sync/send.ts`
- `skills/spec/tools/record/{confirmed,change-kinds}.ts`
- `skills/spec/tools/tests/simulator/{two-people,news}.test.ts`

## Implementation guidance

The largest phase. Read [Plan changes through the hub](../technical.md#plan-changes-through-the-hub), the clash in [Telling instead of blocking](../technical.md#telling-instead-of-blocking) and the [report on saving](../research/2026-12-29-wave-1-how-plan-changes-are-saved.md), which lists each step for a new kind of saved change.

The new kinds each fill in a row from phase 4a.

**When two people change the same thing,** what arrives last counts and both are told. Example: you edit at 10:00 without a network, your teammate at 10:03, yours goes out at 10:10. Yours counts. You hear what you replaced, they hear that you did. No real clash is known. Don't refuse one.

**What must not get lost:** a saved change survives a crash, is applied once also after a lost answer or a repeated command, and is kept whole when it has no place any more. That is how ticks and notes work today.

**New phases** keep the number and file name they got when they were saved. Their file is written here and published like any document.

**Try to break it** in the simulator: a tick between saving and arriving, a crash after saving, a lost answer, the command run again after another revision, two people, two edits by one author before anything is sent.

**Traps**
- The planner runs inside the hub's transaction. No Git, no files.
- An old sender leaves the new kind alone and sends what comes after it. The later edit must still count. Try it with 2.119.1 and a hub of its own.
- A revision over several specs has to be found under each of them.
- Plans that are still in files keep today's direct path.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
