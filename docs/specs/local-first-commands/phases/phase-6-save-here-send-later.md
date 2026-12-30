---
work: code
code: true
---

# Phase 6 — Plan changes save here first

**Goal:** A plan change is saved in the hub, returns at once and is delivered in the background. Whoever it touches is told.

**Outcome:** Changing a plan takes about a second instead of minutes. If it touches work in progress, the worker and overseer are told and decide. The team sees it within minutes.

**Files to touch:**
- `skills/spec/tools/plan/revision/`
- `skills/spec/tools/plan/intents.ts`
- `skills/spec/tools/record/{save-change,next-group,unsent,plan-writes}.ts`
- `skills/spec/tools/sync/send.ts`
- `skills/spec/tools/publish/revision.ts`
- `skills/spec/tools/claims/revision-claim.ts`
- `skills/spec/tools/sessions/news-rules.ts`
- `skills/spec/oversee-crew.md`

## Implementation guidance

The largest phase. Read [Plan changes through the hub](../technical.md#plan-changes-through-the-hub), [Telling instead of blocking](../technical.md#telling-instead-of-blocking) and the [report on saving](../research/2026-12-29-wave-1-how-plan-changes-are-saved.md), which lists each step for a new kind of saved change.

**Tell, don't block.** Anton: "I would much rather prefer to notify workers that something happened [...] rather than just blocking something." So the temporary locks go, and so does the refusal to change a phase somebody works on. When two people change the same thing, the newest counts and the other is told what it replaced. No real clash is known. Don't add a check for one.

**What must not get lost:** a saved change survives a crash, is applied once also after a lost answer, and is kept whole when it has no place any more. That is how ticks and notes work today.

**Order of delivery:** the text of a new phase first, then the board. The first push runs the project's hooks for one ref. The second needs none.

**Overseers talk freely.** `oversee-crew.md` says to write to another overseer only for a conflict, dependency, incident or handover. Anton called such a limit "overly strict". Say instead that status is on the board and that they can write to each other whenever it helps.

**Traps**
- The planner runs inside the hub's transaction. No Git, no files.
- An old sender must leave the new kind alone. Try it with 2.119.1 and a hub of its own.
- A revision over several specs has to be found under each of them.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
