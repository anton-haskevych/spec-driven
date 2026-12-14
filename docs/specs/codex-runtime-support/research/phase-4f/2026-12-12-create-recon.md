# Rank 30 · 4f file creation recon

One read-only wave at 0b6bff5f. request_recon followed approval and persistence. validation_recon followed policy, registration and fixtures. I verified both against the callers. Paths below start at skills/spec/tools.

## Seam

- runtime/codex/planning-request.ts:17–32,104–133 and author-review-cycle.ts:58–73 dispatch the private request. planning-entry-native.ts:16–76 selects the busy author and installed skill. planning-entry.ts:38–64,180–223 uses the saved brief, current head and sorted bytes. author-review-plan.ts:23–52 reconstructs those same decisions. Keep the approval format and historical reader.
- runtime/planning.ts:35–50,202–239 checks both trees and committed lenses. planning-spin-off.ts:59–74,190–196 protects seed additions and fields. Ordinary planning-entry-local.ts:120–149 checks taxonomy and gate tasks but allows dropping earlier decisions. Its commit at 166–203 rechecks around staging. planning-entry.ts:118–140 accepts doctor warnings and retains staged work on late refusal.
- create.md §6 calls for a full set. planning-entry-local.ts:22–35 checks paths and four required names. doctor/run.ts:36–47, doctor/phases.ts:12–28 process recognized rows only. Neither establishes a one-to-one mapping or requires deliverables.

## Reuse

Use core/spec-state.ts:51–75 with a draft reader, plan/entry-tasks.ts:19–25, pr/groups.ts:13–21,61–75, core/taxonomy.ts:9–29 and doctor validators for references, ledger and gates. graph/checks.ts:16–39 and doctor/phase-edges.ts:8–33 cover known links and cycles. Preserve existing authority checks. No board fallback or public activation.

## Testing estimate

First test a complete draft with progress replaced by prose against creation. Expect refusal, currently accepted. Use bun run test:fast ./skills/spec/tools/tests/file-creation.test.ts. Build from tests/planning-complete.ts:5–139. Keep tests/planning-entry.test.ts (244) and planning-live-cases.ts (277) unchanged. Register via planning-prep-cases.ts:136 and pilot-workspace.git.test.ts:80. Mirror idea-promotion-request.ts:15–59 using planningSession with removed test drivers. Include stale history and changed research, projected fields and exact Git paths. Use only audited cases in disposable pairs. No actual hosts, shared actions or full suite. Isolate Git history checks from policy. No extra recon wave needed.
