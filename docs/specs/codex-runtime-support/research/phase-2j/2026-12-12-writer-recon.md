# Phase 2j writer participation recon · 2026-12-12

Rank 7/36, group P at 5f8331b065f229b09581c75c26488b551f20a520. One phase-exec wave. Independent Codex readers participation (authority and callers) and fixtures (tests, runtime and libraries) completed read-only. No code execution by delegates. Paths below start at skills/spec/tools.

## Seam

- runtime/codex/writer-pair.ts:50–64,91–143 requires both local sources complete, checks identity, then reads both catalogs before consulting the project. It repeats at refresh, compares both observations and calls installedPair. Missing session injection reaches managed.ts:157–174. writer-host.ts:46–95 reads one receipt envelope before its catalog but verifies rows later. runtime/claude/installation.ts:50–58 calls its supplied runner.
- runtime/writer-participation.ts:37–117 already joins live sessions, physical paths, start directories, holder-qualified claims, registrations and jobs to the two hosts' selections. It accepts observations without catalog fields. writer-project.ts:94–150 and writer-project-local.ts:32–86 gather the durable inventory, including reservations and outbox work. Inventory failure is a hold. A selected chat subset never narrows occupancy.
- runtime/writer-contract.ts:41–58,107–157 and runtime/codex/ownership-entry.ts:27–52 require two checked installations and the one-time restart or active generation. technical.md:121–127 requires a hold even for verified exclusive coverage here. No exclusive writer authority exists.
- paired-operations.ts:87–123 populates a map in readHost and consumes it in readProject through paired-operations-scope.ts:41–61. Reordering every callback breaks mixed use. writer-project.test.ts:140–164 detects claims arriving during catalog reads. Retain the final read.
- installed-selection.ts:18–82 wraps the host function, paired-operations.ts:35–54 refreshes it independently, paired-cleanup.ts:62–94 performs separate discovery, native-claim-recovery.ts:263 reads both directly. peer-selection.ts:23–42 may read a catalog inside selection gathering. No authorization to migrate these callers. crew-registry-read.ts:122 → crew-registry-capacity.ts:46–48,98 is a separate roster effect belonging to 3b.

## Reuse and testing estimate

Use writer-host.test.ts:49–90,164–208 with runtimeSession, asyncStubRunner (stub-runner.ts:25–35), recorded catalog requests and copied local candidate assets. Give the project a required job whose source-qualified session is missing. Expect refusal and empty CLI/RPC traces. Current refusal happens after one catalog round. Run bun run test:fast ./skills/spec/tools/tests/writer-host.test.ts. Exercise changed evidence, retry, cancellation and mixed positives. writer-pair.test.ts:51–95,132–151 and writer-pair-project.test.ts:39–138 cover identity, matched closed peers and rollback. No real Git required by these ports.

Bun 1.4.4 has the existing structuredClone, AbortSignal and Promise helpers used at writer-pair.ts:94,148–158. Use existing Result ports and deep equality. No new library. Pair and host files are 160 and 112 lines, tests both 208. Host IO is intertwined with receipt validation. Split at that boundary. No new test harness or guarded fixture edits.
