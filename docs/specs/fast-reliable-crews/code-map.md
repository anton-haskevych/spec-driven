# Code map for fast, reliable crews

Record load-bearing files here as each change ships. See the [technical contract](technical.md) for the planned touch points.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/crew/verified-handoff.ts` | Checks the worker’s published changes, required checks and ownership | 1 |
| `skills/spec/tools/crew/pickup-evidence.ts` | Records whether dispatch could have acted and whether the worker requested continuation | 1 |
| `skills/spec/tools/commands/crew/delivery.ts` | Reconstructs outstanding PR notices from current assignments and published groups | 1 |
| `skills/spec/tools/tests/crew-incident.ts` | Replays the two-final history and checks retained ownership before and after publication | 1 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/runtime/codex/native-crew.ts` | Confirms the same terminal execute turn and shutdown twice | `ledger/decision-ordinary-attempt.md` |
| `skills/spec/tools/runtime/legacy-writer.ts` | Records the first possible effect before dispatch | `ledger/decision-ordinary-attempt.md` |
| `skills/spec/tools/commands/crew/tick-retire.ts` | Rechecks evidence after host confirmation, before removing an assignment | `ledger/decision-ordinary-attempt.md` |
| `skills/spec/tools/crew/completion.ts` | Matches delivery to each group’s recorded PR head and hold | `ledger/decision-delivery-per-head.md` |

## External references

- [Claude Code plugin executables](https://code.claude.com/docs/en/plugins/manifest-reference)
- [Codex plugin packaging](https://developers.openai.com/plugins/build/plugins)
- [Bun subprocesses](https://bun.com/docs/runtime/child-process)
