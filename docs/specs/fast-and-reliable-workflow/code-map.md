# Code Map — Fast and reliable parallel work

See [technical boundaries](technical.md) for the starting points. Record the files that carry the behavior as each change lands.

## Introduced by this spec

### Publishing one plan

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/publish/scoped-docs.ts` | Capture the committed folder and explicit companions before refresh. | phase 1 |
| `skills/spec/tools/publish/doc-receipts.ts` | Compare each path with its accepted local version. | phase 1 |
| `skills/spec/tools/publish/doc-proposal.ts` | Construct comparison trees and validate the destination-only result. | phase 1 |
| `skills/spec/tools/publish/named-save.ts` | Deliver a captured request and retain the selection for conflict resolution. | phase 1 |

### Reading one plan

| File | Role | Phase |
|---|---|---|

## Existing files touched

### Publishing one plan

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/publish/publications.ts` | Record accepted path versions in the same transaction as push confirmation. | `ledger/decision-scoped-receipts.md` |
| `skills/spec/tools/commands/publish-docs.ts` | Prepare the same send for direct publication and finish. | `ledger/decision-destination-turn.md` |

### Reading one plan

| File | Why we care | Ledger |
|---|---|---|

## External references

[Project gates](../_playbook/gates.md)
