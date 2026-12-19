# Code map for fast, reliable crews

Record load-bearing files here as each change ships. See the [technical contract](technical.md) for the planned touch points.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/crew/edit-scope.ts` | Resolves phase set targets and compares independent launches in both orders | 2 |
| `skills/spec/tools/commands/crew/targeted-launch.ts` | Checks the selected phase, saved tree, answer or review before dispatch | 2 |
| `skills/spec/tools/workspaces/interrupted-launch.ts` | Verifies the original process group and writer marker | 2 |
| `skills/spec/tools/crew/launch-recovery.ts` | Handles interrupted attempts during ordinary refill | 2 |
| `skills/spec/tools/crew/launch-receipt.ts` | Checks the checkout and reconciles the original native turn | 2 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/commands/crew/launch-session.ts` | Completes placement and brief preparation before recording dispatch intent | `decision-ordinary-attempt.md` |
| `skills/spec/tools/commands/crew/tick-refill.ts` | Shares selection with preview and direct launch | `decision-resume-scope.md` |
| `skills/spec/tools/crew/reservations.ts` | Compares the exact attempt during cancellation and receipt changes | `decision-ordinary-attempt.md` |
| `skills/spec/tools/runtime/codex/worker-start-native.ts` | Checks the first input and sole turn after a lost acknowledgement | `decision-ordinary-attempt.md` |

## External references

- [Claude Code plugin executables](https://code.claude.com/docs/en/plugins/manifest-reference)
- [Codex plugin packaging](https://developers.openai.com/plugins/build/plugins)
- [Bun subprocesses](https://bun.com/docs/runtime/child-process)
