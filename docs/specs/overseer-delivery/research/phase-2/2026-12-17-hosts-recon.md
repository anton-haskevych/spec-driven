# Phase 2 host integration recon, 2026-12-17

Two read-only explorers traced ordinary callers and independent reader tests. Paths start at skills/spec/tools.

## Callers and reuse

spec.ts:17–27 and runtime/codex/ordinary-work.ts:99–121 reach dispatch.ts:88 through ordinary writer protection. runtime/codex/ordinary-planning.ts:30 permits creation only. runtime/codex/invocation.ts:31 separates request words from command arguments. context/request.ts:49 treats extra words as a phase hint. commands/plan.ts:34 accepts explicit extra specs, and plan/revision/save.ts:56 checks the preview. Neither can authorize a second target from a native request. Keep assignment and review restrictions including commands/phase/task.ts:21.

## Test and obstacles

Use tests/codex-packaged-entry.git.test.ts:23 and tests/ordinary-commands.ts:16–26 for installed calls, plus tests/plan-command.git.test.ts:43 for real transfer assertions. The existing ordinary case has a 30-second limit. Exercise the new contract separately with the same setup. First run bun test codex-packaged-entry.git.test -t 'ordinary revision'. Expect the packaged update to preview a two-spec transfer, which currently fails authorization. Assert that a single-spec request cannot add another target and that a fresh reader sees the final assignments. The shared dispatcher can exercise the other caller without launching Claude.

Keep the I/O in commands and test through the existing packaged fixture. No at-cap adapter needs new behavior.
