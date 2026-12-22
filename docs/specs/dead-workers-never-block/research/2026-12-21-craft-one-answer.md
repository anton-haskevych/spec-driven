---
date: 2026-12-21
lens: craft
slug: one-answer
brief: product-brief.md
---

# Craft recon — Placement, tests and extraction

*Source of record — do not edit. Distilled into the spec by `/spec create`.* Paths start at `skills/spec/tools/`, tests at `skills/spec/tools/tests/`. Two agents read code. Nothing was executed.

**Corrections to wave 2.** There are eight process-death checks, not five. The missed ones are `trees/prune-background.ts:73-91`, `page/process.ts:103-106` and `sessions/proc-starts.ts:71-79`. Two tests listed there as changing should keep their hold: `claim-command.git.test.ts:104` (liveness is truly unknown, only its "take it over" advice is wrong) and `legacy-writer.test.ts:133` (the marker was replaced, not abandoned).

## New files and exemplars

| Need | Placement | Exemplar |
|---|---|---|
| Pure decision with reasons (rows, reservations, claims, locks) | top-level `runtime/` | `close/verdict.ts:47-80`, facts in, `kind` union out, reasons on each variant |
| Gatherer for both hosts | beside the decision, Codex evidence injected through `CrewHost` and `CrewDeps.machine` | `close/gather.ts:34`, `runtime/read-sessions.ts:13-55` |
| Process probe: alive, gone, unknown | `core/pid-file.ts` | `sessions/proc-starts.ts:42-79` |

- `runtime-boundaries.test.ts:10-22` stops claims, board, trees, crew and top-level runtime from importing host folders, even through helpers.
- Files are kebab-case nouns. Deciders are nouns, gatherers start with gather, load or read. `Result<T>` for two outcomes, a `kind` union for more.
- 250 lines per file is guidance. `workspaces/coordination.ts` (252) and `board/load.ts` (250) are at it, `background-admission.ts` (226) and `tick.ts` (216) are close.
- Do not use `sessionPresence` as proof of death. It reports an unloaded Codex thread as absent.

## Fixtures

| Case | Reuse | Create | Host |
|---|---|---|---|
| Row whose job is gone | `crew-tick-fast.ts:21,28`, `crew-fake-deps.ts:35` | another run's dead row beside a launch | `crew-targeted`, `crew-ordinary-holds` |
| Crashed Claude job saved as working | `crew-capacity-restart.test.ts:27`, `sessions-process-check.test.ts:17` | gone PID, reused PID, failed `ps` | `crew-capacity-restart` |
| Codex unloaded, finished, unreadable | `crew-native-fixture.ts:55,109`, `codex-worker-observe.test.ts:40` | unloaded but unfinished | `crew-native-host`, `codex-worker-observe` |
| Ended Codex claim | `runtime-claim-factories.ts:9,14`, `factories.ts:78` | ended, absent, unknown rows | `claims-rules` |
| Killed process leaving a `spec:` lock | `crew-worker-restart-process.ts`, `crew-preparation.ts:37` | child stopped with SIGTERM inside a cleanup | `workspace-coordination` |
| Killed prune record | `trees-prune-background.test.ts:12,28,38` | live group, dead group, reused PID | same file |
| Late claim after row removal | `crew-pickup.test.ts:21` | with and without a replacement, both hosts | same file |
| Unsaved edits | `crew-targeted.test.ts:213`, `trees-placement-ports.test.ts:15` | notice in the brief | `crew-targeted`, `crew-brief` |
| Two tries, no progress | `crew-ordinary-holds.test.ts:111`, `crew-recovery.test.ts:29` | counter and progress reset | `crew-ordinary-holds` |
| Real run file, sanitized | `crewTree`, `crew-mixed-history.ts:5` | 40-row fixture, 38 orphaned | `crew-ordinary-capacity` |
| State read by older packages | frozen-reader pattern in `runtime-legacy-readers.git.test.ts:36` | freeze 2.96.0 reservation and run-file readers (`dc82465f`) | new Git test |

All fast except the frozen readers. No test today stops a lease or prune with SIGTERM. `bun run verify` skips Git tests, so run the replays explicitly. Copy the fault loop in `close-gather.test.ts:146` for every new gatherer.

**Tests that change:** `crew-tick-step:64`, `crew-close-out-run:81`, `crew-close-out:36`, `crew-ordinary-capacity:231,296`, `crew-capacity-restart:37`, `trees-prune-background:175` and the abandoned half of `:209`, `crew-legacy-pr:52`, `crew-targeted:243`, `crew-worker-restart:260`.

**Deleted with their repairs:** `crew-incident.ts:57-86`, `crew-ordinary-git.ts:216`, `crew-route.test.ts:55`, `crew-recovery.test.ts:37`, `crew-preparation.ts:64`, `crew-ordinary-capacity:172`, `crew-host.test.ts:112`. Port the competing-owner and live-child assertions first.

## Extraction
1. **Process probe** in `core/pid-file.ts`. The checks share it and keep their own guards. Extend `core-pid-file.test.ts`.
2. **PID plus start time** from `verifySessionProcesses`. Covered by its stubbed test. Start-time comparison needs UTC.
3. **Reasons instead of booleans** in `releaseBackground`, `retireLauncher` and `exitedPreparation`. A failed `Result` is truthy, so callers change in the same commit.

**Do not extract:** `isAlive` callers without review (it reads unclear errors as dead), the process-group check, prune's rule that a parent's exit proves nothing, per-lock removal steps, Codex `inspect`.

## Decisions for create
- How the "this launch was replaced" fact is stored: inside the existing reservation, or in a separate per-launch evidence file.
- Whether Claude writes after pickup check ownership, or only claim take does.
- Whether a blocked job with no live process keeps its slot. The capacity decision keeps it today.
- The name of the shared answer and its states.
- What a lock without a start time needs before it can be cleared.
