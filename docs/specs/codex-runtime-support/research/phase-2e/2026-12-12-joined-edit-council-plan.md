# Phase 2e code council on the joined edit, 2026-12-12

Scope covers a private task edit across approval, a concurrent record change and caller-only removal.

- council_layers, boundary architect, owned dependency direction, clean architecture and maintainability.
- council_record, distributed records engineer, owned stale authority, identity and code smells.
- council_tests, test engineer, owned clean code, deterministic coverage and effect isolation.

Three independent Codex reviewers ran together after personal preflight. Static review only. All read the phase and the adjacent joined-edit recon and preflight notes. All cited paths below start at skills/spec/tools.

## Verdicts

| Question | Boundary architect | Records engineer | Test engineer |
|---|---|---|---|
| Verdict | Approve with two amendments | Approve items 1–3 with two changes | Approve with test changes |
| What hurts | Pending count omits refused work. The writer snapshots late. | Both actors can share a Git author. Partial plans lose ambiguity. | A renamed task can make an invalid stale test pass. |
| What to change | Snapshot identity, check the full queue and keep refusal tests collected. | Register the peer mid-approval, inspect the exact diff and re-read history. | Use repeated text, stable scoped IDs, mutated approval, controlled time and isolated Git. |
| Biggest risk | Substituting the native caller | Approving as one session and committing as another | False proof from a changed selector |

## Adopted

| Amendment | Evidence and reason |
|---|---|
| Capture the original qualified ref and checkout independently of the reviewed copy. Check native evidence before approval and recheck afterward. Test swapping both ref and environment. | All three. commands/managed-board.ts:64–69 starts its snapshot after the callback. Keep its live checks. |
| Check clearQueue before authorization and keep the writer's final queue check. Exercise a refused item with zero authorizations. | Layers. plan/read-plans.ts:73–76 filters refused items. runtime/codex/field-request-guard.ts:7–11 checks the actual directory. |
| Require readWritablePlan on the live pinned record and an existing matching registration. Narrow both parser and resolved operation. | Records and layers. plan/state-source.ts:37–57, sessions/stamp.ts:30–36 and runtime/codex/board-invocation-target.ts:61–95. |
| First red asserts the exact edit for a scoped selector on a two-phase plan with repeated text against an initially refusing function. Test malformed and unrelated requests, missing registration, offline reads, denied and mutated scopes on fakes. | Tests and layers. tests/record-factories.ts:11–25, tests/managed-plan.test.ts:28–44. Only import parseCoordinationRequest for parsing. |
| Register worker, then register overseer during approval. Verify only registration lands. Require one fresh edit, replay a different text for the same scoped ID against the old tip, prove no further approval or write. | Records and tests. commands/managed-plan-edit.ts:81 refuses a moved tip even with the same plan version. |
| Compare exact changed paths, full actor and peer blobs. Re-read attribution and preserved task after removing only the worker. Use deterministic clock, Git-only runner, isolated environment and unconditional cleanup. | All three. context/plan-author.ts:52–64,91–101, tests/git-repo.ts:7–19,80–103. |

## Not adopted, and why

No contested recommendation. All reviewers observed the seed was missing in the assigned tree. The verified untracked recovery file is the reference for reconstruction. writeRecord creates the initial layout metadata, so verify it without adding a second metadata operation. No edits to shared tests, docs or writer contracts. Native confirmation of the exact bytes remains a separate installed obligation. The source check covers approval of the pinned operation only.

No forks. One logical change, one green local commit.
