# Code Map — Saves and Starts Never Get Stuck

Paths start at `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `publish/save-rules.ts` | Which refs leave, and what the answers mean | 5 |
| `publish/queue-rules.ts` | Which failures need somebody, how a queued save stands | 3 |
| `tests/interrupted-saves*.ts`, `tests/cutting-runner.ts` | The guard | 4 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `publish/save.ts`, `publish/snapshot.ts` | Every branch save. Rewritten in phase 5 | `_ledger/gotcha-snapshot-on-branch-not-on-main-becomes-the-base` |
| `publish/save-attempt.ts`, `publish/publications.ts`, `publish/snapshot-checkout.ts` | The notes. Gone in phase 8 | |
| `publish/delivery.ts`, `publish/doc-queue.ts`, `publish/named-save.ts` | The queue for main | |
| `publish/resolve-docs.ts`, `publish/resolve-docs-sides.ts`, `publish/resolve-docs-tree.ts` | Conflict fixes | `safe-to-close/ledger/decision-docs-conflict-resolved-on-main` |
| `core/remote-push.ts` | Judges every push but the all-or-nothing one. Claims depend on "unknown" | |
| `core/land-on-main.ts`, `publish/push.ts`, `publish/push-commit.ts`, `sync/saved-edits.ts`, `record/ref.ts` | Read the answer of a push on their own today | |
| `core/fast-forward.ts` | The one safe way to move a folder. Conflict fixes use it | |
| `close/gather.ts`, `launch/document-starts.ts`, `sync/start-documents.ts` | Read `held` of a queued save | |
| `sessions/dropped-changes.ts` | Lists the kinds of news a session hears | |
| `publish/doc-receipts.ts` | Sets `landed`, which closings wait for | |
| `crew/required-code.ts`, `commands/crew/second-look.ts` | Refuse a worker's folder | |

## External references

- [The approved plan](https://claude.ai/artifact/FVG55bgJEPkMaNycAhpDKv)
