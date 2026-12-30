---
work: code
code: true
---

# Phase 7 — Conflict fixes keep no notes

**Goal:** Two versions of a document are settled while the agent works on.

**Outcome:** An agent can settle a conflict without stopping its other work, as often as it takes. No cost. Medium risk: this is where two people's text meets.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `publish/{resolve-docs,resolve-docs-sides,resolve-docs-tree,resolve-docs-render,snapshot-checkout}.ts`
- `commands/resolve-docs.ts`
- `skills/spec/references/send.md`
- `tests/{publish-resolve-docs.test,resolution-cases}.ts`

## Implementation guidance

[Technical §6](../technical.md#6-conflict-fixes-publishresolve-docsts). The model settles conflicts while agent and teammate keep committing, and never brings the result back to the branch. It still never loses a line. So bringing it into the agent's folder is a convenience and may fail quietly.

The check on the noted commit has one real job today: without it, main's whole files would be laid over the agent's newer text. A real merge does that job. Write that case first: the agent edits another line of the same document during the fix, and both edits are on main at the end.

On main the waiting row in the queue says which documents are being settled, and lands with the result.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `safe-to-close/ledger/decision-docs-conflict-resolved-on-main.md` stands: a side folder, settled on main, never by merging main's code into the branch.
- An old side folder can still hold a stored round from an earlier version. Its commits say enough, so ignore the file.
