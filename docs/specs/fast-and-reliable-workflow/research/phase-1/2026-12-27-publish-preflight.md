# Phase 1 publication preflight

## Findings that change the plan

The existing snapshot is not a filter. publish/snapshot.ts:97-137 uses the name for a label and accepts all spec documents. publish/save-send.ts:77-89 exempts snapshots from content checks and resolutions from hooks. Neither exemption fits an isolated proposal. commands/finish.ts:55-59 has its own cold read. close/finish.ts:34-42 can ask twice and must reuse the same capture.

## House rules and architecture

Dispatch owns timing, the publication layer owns scope and the Git proposal, and the hub stores progress and receipts as plain data. Keep Git in Runner callers outside the hub. Scope is a value shared with close, independent of how Git transports a commit. tests/runtime-boundaries.test.ts:12-25 checks host adapters, not path isolation. The observable proof belongs at dispatch. tests/skill-send-wiring.test.ts:25-34 pins registration advice that is unsafe for unrelated conflicts.

## Amendments

1. Capture before refresh on both routes. Use committed trees for roots including deletions. Share literal path and per-path baseline decisions with close and warnings.
2. Keep direct history only with proof of its full scope. Reuse scratch and merge helpers with synthetic comparison trees for differing bases. Check the final diff against the captured set and send with hooks.
3. Record the accepted pair at the common credit point including reconciliation. Carry the same capture into a private resolution round. Render the commit actually delivered.
4. Split the oversized Git fixture before extending it. Exercise refresh and subsequent peer edits in the first regression. Adjust the registration guidance check to protect the new contract.

## Defaults applied

Keep per-path receipts in the hub beside publication progress.

## Forks for you

None.
