# Code Map — Saves and Starts Never Get Stuck

Paths start at `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `publish/save.ts`, `publish/snapshot.ts` | Every branch save. Rewritten in phase 5 | `_ledger/gotcha-snapshot-on-branch-not-on-main-becomes-the-base` |
| `publish/save-attempt.ts`, `publish/publications.ts`, `publish/snapshot-checkout.ts` | The notes. Gone in phase 8 | |
| `publish/delivery.ts`, `publish/doc-queue.ts`, `publish/named-save.ts` | The queue for main | |
| `publish/resolve-docs.ts`, `publish/resolve-docs-sides.ts`, `publish/resolve-docs-tree.ts` | Conflict fixes | `safe-to-close/ledger/decision-docs-conflict-resolved-on-main` |
| `core/remote-push.ts` | Judges every push | |
| `crew/required-code.ts` | Refuses a worker's folder | |

## External references

- [The approved plan](https://claude.ai/artifact/FVG55bgJEPkMaNycAhpDKv)
