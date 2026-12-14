# Phase 3k · rank 24 · T · caller recon

Two independent read-only Codex explorers (caller_recon and policy_recon) completed one wave. I verified their findings at e9e2e62e and compared 7be7d882 with its parent 6276b23e. All 260 plan hashes and 9 prior and 98 INT9 checksums matched. Only plan docs changed after INT9. Dependencies 3 and 3a are done. No parked question. No overlap with P, O, S or I implementation. Limit checklist edits to the 3k row.

## Seam

Paths relative to skills/spec/tools. runtime/codex/held-controller.ts:10–22 and interactive-controller-run.ts:69–112 only allow explicit hold on the installed path. launch/interactive-request.ts:228–242 opens live native discovery via interactive-request-host.ts:48–76. interactive-hold.ts:90–154,175–248 checks list, group, claims, checkout and proposal, always injecting hold. continuation-entry.ts:95–138 and managed.ts:63–115 replan before launch. The reserved root refresh at runtime/codex/interactive-receiver.ts:147–163 is execute-only.

## Reuse

launch/held-pr-reader.ts:111–182 verifies the final commit and prerequisites, then drops check provenance. board/load.ts:177 uses the project's external patterns. runtime/codex/held-status.ts:30–39,85–115 reads policy at base and tracks descendant fixes without lifting hold. The prior simulator (7be7d882 launch/interactive-pr.ts:181–240) has no application caller and the prior disposable proof manually supplied policy after acknowledgement. Reuse its reviewed permission and close checks, not that shortcut.

## Testing estimate

First fail a real GraphQL fixture at tests/held-pr-reader.test.ts:25 expecting the rollup head. Exercise launch babysit alpha A at the controller using disposable local refs and recording ports. Expect one exact turn, no attempt on missing witness, changed approval or hold, one attempted merge followed by pending for unrelated deployment. tests/interactive-receiver-cases.ts:54–116, continuation-fixture.ts:25–60 and held-pr-fixture.ts:10 supply transport and typed observations. Test registration in crew-launch.git.test.ts:144. Avoid mixed suites and fixture pushes in managed-tree-fixture.ts:27 and continuation-pr-cases.ts:50. High integration cost from filesystem and reservation lifetimes. 248-line interactive-hold, 249-line continuation-entry and 240-line recovered interactive-pr need focused extractions.
