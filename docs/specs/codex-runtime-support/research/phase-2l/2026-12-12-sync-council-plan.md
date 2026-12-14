# Phase 2l code council · 2026-12-12

Scope is receipt-bound local docs conflict recovery across two Git policies. Three concurrent independent read-only Codex reviews, no tests or delegation. Inputs were the assigned phase, adjacent recon and amended preflight, principles and source.
- Layers, principal engineer. Dependency direction, clean architecture and maintenance.
- Transactions, Git engineer. Failure windows, recovery and code smells.
- Proof, test engineer. Approval integrity, clean code and assertions.

## Verdicts

| Question | Layers | Transactions | Proof |
|---|---|---|---|
| Risk | Lease ends before later work if deferred | Snapshot generation changes object IDs | Ready receipt is distinct from sync |
| Change | Narrow checkout and revalidate | Exact diff and atomic ref creation | Red on fresh reader after held entry |
| Failure | Extra spec gets incorporated | Ancestry admits rewind | Late change or lost acknowledgement |

## Adopted

| Decision | Verified reason in skills/spec/tools |
|---|---|
| Red on divergent technical.md after ready. Require structured retained paths on existing sync refusal, then fresh readback after approval. | commands/managed-pickup.ts:150–158 and runtime/managed-edit.ts:79–81 exclude pre-entry divergence and changed pickup text. |
| Use originalProof and ready entryMarker with receiptKey. Distinguish request, adjacent response, completed ready and later publication. | runtime/codex/entry-success.ts:101–140 treats sync as a different marker. |
| Keep SyncRequest main-only. Narrow shared checkout arguments. Verify snapshot base and single file, use stable tips and bytes in question. Check actual result parents and whole diff. | publish/snapshot.ts:75–113 uses HEAD and subject-based selection. commit-onto.ts:8–19 builds one parent. |
| Materialize detached Git objects before final leased reread. Verify exact advertised IDs, actor, bytes, decision and receipt. Verify feature and create deterministic private ref in a single Git transaction. | runtime/managed-edit.ts:82–87 checks before effect. managed-edit-checks.ts:41–57 accepts an ancestor range. |
| Refuse collisions, deletion, markers and independent edits. Recover with a separate reader after lost acknowledgement. | publish/resolve-docs.ts:107–119 can reset or remove. Never share that send path. |

## Not adopted, and why

No disagreement. Git cannot promise simultaneous remote and local mutation. The resolution only creates a private ref and carries exact source evidence. No native binding, publication, progress, claim release or new CLI.

Goal for one implementation unit is a recoverable local commit for exactly the approved conflicting document. Start with the preapproval path assertion in the dedicated sync fixture. Cover both policies and late failures through the private adapter, then run isolated regressions and all local gates.
