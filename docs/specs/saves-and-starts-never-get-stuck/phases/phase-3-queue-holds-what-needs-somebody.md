---
work: code
code: true
---

# Phase 3 — The queue holds only what needs somebody

**Goal:** A save from main waits for a person or agent only when one is needed, and its session hears of it.

**Outcome:** A save made on main no longer gets stuck for good, and the agent hears by itself when two people changed the same lines. No cost. Medium risk: the queue also decides when a phase can be given back.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `publish/{delivery,named-save,doc-queue,doc-pins,doc-receipts}.ts`
- `commands/{publish-docs,document-main}.ts`
- `hub/{schema,document-tables,event-kinds}.ts`
- the news hook under `hooks/` that prints `saved-edits`
- `skills/spec/references/tools/publication.md`, `skills/spec/references/send.md`
- `tests/{finish-never-waits,main-writers}.test.ts`, `tests/scoped-publication.ts`

## Implementation guidance

[Technical §5](../technical.md#5-the-queue-for-main-publishdeliveryts-named-savets-doc-queuets). Today every error but a missing answer sets `held = 1`, and nothing ever clears it. Turn that around: name what needs somebody, and try everything else again with the back-off that `document-main.ts` already has.

A save knows whether it landed by looking for its pinned proposal in main's history. With that check before each try, `namedSave` needs neither `openSave` nor a row in `publications`.

Taking over is the delicate part. Closings, waiting starts, take-overs and crews wait for the ids of saves. So the older row lands together with the newer one and is never deleted. A newer save may take over only when its source contains the older one's. Otherwise the two are from different histories, and both go their way.

For the news line follow `saved-edits` from `sync/send-work.ts` to the hook. Codex has its own hook entry, check both.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `2026-12-30-probes/main-queue-lost-race.ts.txt` shows the dead end: one lost race, then every later save is refused with the same words.
- Two rows of the table in phase 4 belong to this queue. If that table is on main when you start, turn its expected failures around here.
