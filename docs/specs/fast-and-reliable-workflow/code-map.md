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
| `skills/spec/tools/workspaces/plan-changes.ts` | Resolves historical and current plan paths and shares immutable Git comparisons within one operation. | phase 2 |

### Coordinating main

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/publish/destination-turn.ts` | Wait for one project and destination ref, renew ownership before sending and release on exit. | phase 3 |

### Closing with publication pending

| File | Role | Phase |
| --- | --- | --- |
| `skills/spec/tools/hub/document-tables.ts` | Store named saves and requested starts independently of the board sender. | phase 4 |
| `skills/spec/tools/publish/doc-queue.ts` | Compare against earlier saves and bind the source and scope. | phase 4 |
| `skills/spec/tools/publish/doc-pins.ts` | Keep Git inputs and proposals reachable through recovery. | phase 4 |
| `skills/spec/tools/publish/delivery.ts` | Deliver in path order and retain holds. | phase 4 |
| `skills/spec/tools/sync/start-documents.ts` | Wake the detached process on save and normal recovery. | phase 4 |
| `skills/spec/tools/commands/document-main.ts` | Run delivery and resume requested starts outside the author session. | phase 4 |
| `skills/spec/tools/launch/document-starts.ts` | Bind authorized starts to exact versions and host identities. | phase 4 |
| `skills/spec/tools/commands/resume-starts.ts` | Resume placement and reconcile lost start replies. | phase 4 |

## Existing files touched

### Publishing one plan

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/publish/publications.ts` | Record accepted path versions in the same transaction as push confirmation. | `ledger/decision-scoped-receipts.md` |
| `skills/spec/tools/commands/publish-docs.ts` | Prepare the same send for direct publication and finish. | `ledger/decision-destination-turn.md` |

### Reading one plan

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/plan/join-copies.ts` | Resolves the surviving copy and loads the branch point or a confirmed landed head. | |
| `skills/spec/tools/plan/join-tasks.ts` | Distinguishes inherited ticks from fresh evidence for both join and validation. | |
| `skills/spec/tools/commands/join-tidy.ts` | Plans cleanup before checking the proposed files with local and remote holders. | |

### Coordinating main

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/publish/save-attempt.ts` | Take the main turn before reserving a main sender. | `ledger/decision-destination-turn.md` |
| `skills/spec/tools/publish/publish.ts` | Compose and conditionally send both lane and author snapshots. | `ledger/decision-destination-turn.md` |
| `skills/spec/tools/core/land-on-main.ts` | Let field writers wait asynchronously and reconcile uncertain pushes. | `ledger/decision-destination-turn.md` |
| `skills/spec/tools/core/remote-push.ts` | Classify the requested ref for every main writer. | |
| `skills/spec/tools/close/finish.ts` | Keep the current send result and stop on refusal. | `ledger/decision-deferred-release.md` |

### Closing with publication pending

| File | Why we care | Ledger |
| --- | --- | --- |
| `skills/spec/tools/sessions/closings.ts` | Recheck the revision and exact saves before returning a claim. | `ledger/decision-deferred-release.md` |
| `skills/spec/tools/close/gather.ts` | Verify pins and distinguish later edits from queued work. | `ledger/decision-scoped-receipts.md` |

## External references

[Project gates](../_playbook/gates.md)
