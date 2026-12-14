# Phase 2v · Scoped board changes and local status

Launch rank 48, lane O, private base `2d9567c1c56fcd5e0d65fd5f78b16daab575728a`. The priority revision maps this phase to 45. Owner thread `session-28671baf`. The handoff containing this note identifies the tested revision. See [recon](2026-12-13-board-recon.md), [preflight](2026-12-13-board-preflight.md) and [council](2026-12-13-board-council-plan.md).

## What the user decides

At `22e7ec7b`, update.md lines 41–55 applied file changes directly. The later `6e621674` added the joined record, scoped phase edits, join maintenance and plan apply (SKILL.md lines 133–134 and 166–170, update.md lines 45–47). Both status modes report the requested spec. The private post-3l path at `e23bce1e` required a second turn for plan operations. At the pinned base, a full batch and edit were blocked, a join asked again and the dispatcher refused a draft.

An explicit scoped change now uses its original instruction. Multiword operands use double quotes with JSON escaping. A bare update or create can preview a proposal. Actual removals and destructive unjoin retain their decision paths. No new approval mode, activation or publication right follows from this change.

## Private proof

The registered cases in `skills/spec/tools/tests/record-plan-changes.git.test.ts` use disposable file origins. The external boundary supplies the native selection, session inventory, catalog and Git transport fault observations. The application resolves the actor and permitted operation, checks writers, plans the change, publishes under lease and reads it back.

- `scopedBatch` and `scopedEdit` enter `runCoordinationRequest` without a reply. The wrong phase, reversed order and a single task containing a flag cannot spend the request. The intended record has the expected phase, task order, parent and qualified stamp. Repeating the selection cannot send again.
- `scopedJoin` verifies the published banner, source commit and record separately. Tidy requires its own explicit scope. `scopedImport` verifies the source commit and editor of an ordinary completed task. `scopedChoice` keeps a broad update and a task drop in preview.
- `scopedLostEnd` loses the deletion acknowledgment. Readback finds the exact attempted child. `approvedDraft` enters through the dispatcher and reaches `runPlanApply`. A separate bare create preview sends nothing and shows no proposal identifier. The attempt cases exercise original-turn and later-turn recovery, changed draft, preexisting local file, modified history, competing owner, rejected sends and lost acknowledgments. A later turn can finish the verified attempt without repeating creation. Unverified delivery stays pending.
- `record-readers.git.test.ts` calls `runCodexObservation` with a file target and an unrelated frozen safe-to-close plan. The pinned caller reproduced the installed refusal. The corrected caller returns the requested table with the original identity and read-only notice, no record fetch and a clean worktree. A frozen target, missing or duplicate name, local context, local board, portfolio table and nonlocal status remain blocked in that fixture. The cached record and its overlays still participate. This exception changes only unrelated file-banner checks.

## Adoption and release

The actual worker used file-backed private Codex transport. D1's installed 2.89.0 observation at `8819ea94` failed before returning a table. No installed retry, host trial, live board action or public delivery was performed. The paired adapter retains transcript and independent authority checks. Its one-turn path needs a caller supplying the scoped request and real native evidence. Group O owns the installed repeat, both-editor checks, interrupted operation and public capability verification. Keep phase 6 and ship held. Merge-back onto the newer H and promotion each require their own grant.
