# Code map for fast, reliable crews

Record load-bearing files here as each change ships. See the [technical contract](technical.md) for the planned touch points.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `bunfig.fast.toml` | Selects Git-free tests and loads the test debt check | 6 |
| `scripts/version.ts` | Checks or updates all three version declarations in a plugin copy | 6 |
| `skills/spec/tools/tests/contributor-checks.ts` | Checks runtime syntax in the fast suite and on changed files | 8 |
| `scripts/contributor-checks.ts` | Adapts project hooks from .codex/hooks.json and .claude/settings.json to bounded suggestions | 8 |
| `skills/spec/tools/crew/verified-handoff.ts` | Checks the worker’s published changes, required checks and ownership | 1 |
| `skills/spec/tools/crew/pickup-evidence.ts` | Records whether dispatch could have acted and whether the worker requested continuation | 1 |
| `skills/spec/tools/commands/crew/delivery.ts` | Reconstructs outstanding PR notices from current assignments and published groups | 1 |
| `skills/spec/tools/tests/crew-incident.ts` | Replays the two-final history and checks retained ownership before and after publication | 1 |
| `skills/spec/tools/crew/edit-scope.ts` | Resolves phase set targets and compares independent launches in both orders | 2 |
| `skills/spec/tools/commands/crew/targeted-launch.ts` | Checks the selected phase, saved tree, answer or review before dispatch | 2 |
| `skills/spec/tools/workspaces/interrupted-launch.ts` | Verifies the original process group and writer marker | 2 |
| `skills/spec/tools/crew/launch-recovery.ts` | Handles interrupted attempts during ordinary refill | 2 |
| `skills/spec/tools/crew/launch-receipt.ts` | Checks the checkout and reconciles the original native turn | 2 |
| `skills/spec/tools/commands/crew/controller.ts` | Serializes controller effects and protects named scope during board dispatch | 3 |
| `skills/spec/tools/commands/crew/transfer-context.ts` | Reads run, board and available predecessor history before transfer | 3 |
| `skills/spec/tools/commands/crew/pause.ts` | Pauses or reactivates only the selected run | 3 |
| `skills/spec/tools/crew/short-command.ts` | Expands a named tick before either host dispatches it | 7 |
| `skills/spec/tools/publish/handoff-docs.ts` | Verifies scoped publication by replay at a unique merge base | 4 |
| `skills/spec/tools/crew/claim-recovery.ts` | Binds ordinary claim bytes and the original mirror to the stopped attempt | 4 |
| `skills/spec/tools/runtime/codex/bootstrap-stop.ts` | Confirms a native stop before entry and resolves a missing native receipt | 4, 5 |
| `skills/spec/tools/commands/crew/launch-control.ts` | Rechecks controller and run scope for individual sends and receipt updates | 5 |
| `skills/spec/tools/workspaces/admission.ts` | Distinguishes transient contention and releases markers for observation | 5 |
| `skills/spec/tools/workspaces/publication-token.ts` | Preserves the interrupted publication identity checks | 5 |
| `skills/spec/tools/tests/crew-parallel.test.ts` | Exercises overlap, shutdown and retirement during another launch | 5 |
| `skills/spec/tools/tests/crew-parallel-git.ts` | Pauses Git and background subprocesses until a sibling receipt lands | 5 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/board/load.ts` | Separates published status from PR discovery and shares one worktree observation | [Measurements](research/phase-6/2026-12-18-reads-report.md) |
| `skills/spec/tools/core/spec-folders.ts` | Matches exact directory entries while preserving duplicate order | [Measurements](research/phase-6/2026-12-18-reads-report.md) |
| `skills/spec/tools/tests/real-git/fast-tier.ts` | Checks the Git log even when a test exits early | `ledger/decision-bun-gates.md` |
| `skills/spec/tools/tests/real-git/scan.ts` | Follows lazy imports and reuses completed misses for matching targets | [Checks](research/phase-8/2026-12-18-8.5-measurements.md) |
| `skills/spec/tools/runtime/codex/native-crew.ts` | Confirms the same terminal execute turn and shutdown twice | `ledger/decision-ordinary-attempt.md` |
| `skills/spec/tools/runtime/legacy-writer.ts` | Records the first possible effect before dispatch | `ledger/decision-ordinary-attempt.md` |
| `skills/spec/tools/commands/crew/tick-retire.ts` | Rechecks evidence after host confirmation, before removing an assignment | `ledger/decision-ordinary-attempt.md` |
| `skills/spec/tools/crew/completion.ts` | Matches delivery to each group’s recorded PR head and hold | `ledger/decision-delivery-per-head.md` |
| `skills/spec/tools/commands/crew/launch-session.ts` | Completes placement and brief preparation before recording dispatch intent | `decision-ordinary-attempt.md` |
| `skills/spec/tools/commands/crew/tick-refill.ts` | Fills independent lanes in priority order using shared selection | `decision-resume-scope.md` |
| `skills/spec/tools/crew/reservations.ts` | Compares the exact attempt during cancellation and receipt changes | `decision-ordinary-attempt.md` |
| `skills/spec/tools/runtime/codex/worker-start-native.ts` | Checks the first input and sole turn after a lost acknowledgement | `decision-ordinary-attempt.md` |

## External references

- [Claude Code plugin executables](https://code.claude.com/docs/en/plugins/manifest-reference)
- [Codex plugin packaging](https://developers.openai.com/plugins/build/plugins)
- [Bun subprocesses](https://bun.com/docs/runtime/child-process)
