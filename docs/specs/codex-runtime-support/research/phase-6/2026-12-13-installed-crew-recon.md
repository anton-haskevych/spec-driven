# Phase 6 · Installed crew recon · 2026-12-13

Rank 50, U with T, S, V, W and P. Independent entry, worker and toolchain reports, checked against private 80906d07. Paths relative to skills/spec/tools unless specified.

## Seam and reuse

- ../SKILL.md:31 and ../../spec-oversee-crew/SKILL.md:10 route to ../native-entry.md:56. There is no named crew bootstrap. runtime/codex/invocation.ts:41 requires the pilot checkout argument. codex.ts:48 and runtime/codex/entry.ts:63 expose the real parser but require an injected JoinedCrew. Keep status and pilot dispatch separate.
- runtime/codex/joined-crew.ts:49–117 already selects and dispatches through crew-worker.ts:42–89. joined-controller.ts:41–84 checks machine and daemon before binding the exact active input. joined-selection.ts:46–68 requires existing worktrees. joined-follow.ts:74–119 runs one wait and tick. No production driver supplies another pass.
- runtime/codex/crew-registry-read.ts:49–62 and writer-pair.ts:61–74,124–164 require both complete sources. runtime/writer-contract.ts:42–58 requires both installed packages. managed.ts:142–165 would discover Claude. Stop beforehand per technical.md:189–195. Machine migration, current census, verified delegation on the exact launcher, controller registration and shutdown remain distinct inputs.
- runtime/codex/worker-start.ts:99–127 sends a real brief. joined-work.ts:125–145 verifies the worker separately but needs a command. commands/worker-step.ts:68 rejects spec branches. Reuse publish/managed-lane.ts:135–248, runtime/codex/lane-receipt.ts:33–90 and commands/release-check.ts:51–96 for scoped merge-back. Check release and both refs in runtime/codex/worker-publication.ts:144–204 and worker-cleanup.ts:51–68.
- tests/crew-joined-ports.ts:28–58 supplies observations, enrollment and delegation. tests/crew-joined-refill-git.ts:102–145,181–221 supplies process and archive, manual restart and pause. runtime/codex/worker-processes.ts:184–211 only verifies one supervised command. Preserve this hold for arbitrary tools and descendants.
- Bun 1.4.4, existing Unix socket, node:util and recording preload are sufficient. The [start reply](https://github.com/openai/codex/blob/rust-v0.177.1/codex-rs/app-server-protocol/schema/typescript/v2/ThreadStartResponse.ts) cannot establish actual child delegation.

## Testing estimate

First run the packaged codex.ts named canonical and alias request without a pilot path, with the recording preload. Expect a paired writer hold and zero runner calls. Current parser demands a legacy path. Use bun run test:fast with the registered entry test. Exercise actual commands and local refs via tests/crew-tick.git.test.ts:34 with bounded external doubles. Challenge missing proof, changed tips, competing requests and recovery. Keep entry.ts (246), tests/crew-joined-start-git.ts (248) and worker-start.ts (near cap) short. Installation and real workers remain unproved.
