---
work: code
code: true
---

# Phase 3 — The queue holds only what needs somebody

**Goal:** A save from main waits for a person or agent only when one is needed, and its session hears of it.

**Outcome:** A save made on main no longer gets stuck for good, and the agent hears by itself when two people changed the same lines. No cost. Medium risk: the queue also decides when a phase can be given back.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `publish/{delivery,named-save,doc-queue,doc-pins,doc-receipts}.ts`, `publish/queue-rules.ts` (new, with its own unit test)
- `sync/start-documents.ts`, `launch/document-starts.ts`, `close/gather.ts`: they read `held` or print how a save stands
- `sessions/dropped-changes.ts`: who hears the news. `publish/{resolve-docs,resolve-docs-tree}.ts`: leftovers on main
- `commands/{publish-docs,document-main}.ts`
- `hub/{schema,document-tables}.ts`
- `skills/spec/references/tools/publication.md`, `skills/spec/references/send.md`
- `tests/{finish-never-waits,main-writers}.test.ts`, `tests/scoped-publication.ts`

## Implementation guidance

[Technical §5](../technical.md#5-the-queue-for-main-publishdeliveryts-named-savets-doc-queuets). Today every error but a missing answer sets `held = 1`, and nothing ever clears it. Turn that around in `queue-rules.ts`: a closed list of failures, each with "try again" or "waits for somebody", so that a new one doesn't compile until somebody decides. The back-off in `document-main.ts` is there already.

A save knows whether it landed by looking for its pinned proposal in main's history. With that check before each try, `namedSave` needs neither `openSave` nor a row in `publications`. That row's update is also the only thing that sets `landed` and writes the receipts today (`publish/publications.ts`, `creditDocuments`). Give that its own change in the hub first, or no closing ever ends.

Taking over is the delicate part. Closings, waiting starts, take-overs and crews wait for the ids of saves. So the older row lands together with the newer one and is never deleted. And the newer row holds only what changed since the older one, compared with the older one's text. Landed alone it would leave out files or report false conflicts, so the sender works out the difference again over both, with the function that every new save uses. The case to write first: an older save of documents A and B is held, a newer one changes only A, and both arrive.

For the news line follow `saved-edits` from `sync/send-work.ts` through `sessions/dropped-changes.ts` and `sessions/news.ts`. Both hosts read it there. Test it with a session that has closed, which is the usual case after `finish`.

Think of what is there on the day of the release: saves that are held already, and a note in `publications` for main that `namedSave` no longer clears. Technical §5 and §2 (*Leftovers*) say what becomes of each.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `2026-12-30-probes/main-queue-lost-race.ts.txt` shows the dead end: one lost race, then every later save is refused with the same words.
- Two rows of the table in phase 4 belong to this queue. If that table is on main when you start, turn its expected failures around here.
