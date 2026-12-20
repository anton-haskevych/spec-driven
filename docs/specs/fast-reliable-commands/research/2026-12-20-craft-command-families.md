---
date: 2026-12-20
lens: craft
slug: command-families
brief: product-brief.md
---

# Keep each operation with its existing owner

*Immutable synthesis of the craft review for [the brief](../product-brief.md), [ordinary callers](2026-12-20-wave-1-real-commands.md) and [recovery evidence](2026-12-20-wave-2-safe-recovery.md). Paths start at `skills/spec/tools/` on e58b1544. Candidate names are options for design.*

## File placement and reuse

| Concern | Existing owner and bounded change | Candidate home if extraction earns its cost |
|---|---|---|
| Timing | `core/run.ts:1–36,56–78` owns spawn, exit and pipes. `runtime/codex/probe-rpc.ts:43–66,97–126` owns the connection and request. The caller knows the operation and stage. | `core/command-timing.ts` for a shared elapsed-time collector alongside the runner types. Keep platform logic out of shared code. |
| Discovery | `runtime/codex/probe.ts:39–78`, `scan.ts:15–22`, `desktop-caller.ts:19–71` and `verify-session.ts:9–55` already divide endpoint, metadata, process and caller checks. | `runtime/codex/daemon-endpoint.ts` if selection becomes distinct from the observation, following `writer-instance.ts:5–14`. |
| Publication | Keep orchestration in `commands/publish-docs.ts:13–37`, ref selection in `publish/snapshot.ts:39–65` and push policy in `publish/push.ts:53–89`. Reuse the typed porcelain categories in `core/remote-push.ts:20–43`. Ordinary pushes run their hooks. | `publish/docs-attempt.ts` only for evidence that must survive interruption. Compare `publish/review-attempt.ts:6–20` and `managed-lane-attempt.ts:22–58`. Do not transfer their approval policy. |
| Worker messages | `runtime/codex/worker-message.ts:49–130` owns delivery, `ordinary-history.ts:9–46` and `worker-pages.ts:8–29` verify history. | `runtime/codex/worker-message-receipt.ts` alongside `worker-handoff.ts:27–46` for host-specific evidence. Follow the ownership checks of `crew/launch-receipt.ts:18–30`. Initial launch, worker pickup and follow-up are distinct. |
| Checks and reads | `commands/doctor.ts:21–44` already accepts common inputs. Keep path validation in `commands/doctor-file.ts:23–40` and distinct guide, phase and frozen-file rules in `hooks/spec-file-check.ts:41–125`. Reuse availability checks in `commands/observe.ts:89–112` for named reports. | Existing files suffice. `commands/spec-status.ts` is a writer. Keep it outside the read path. |

The package includes new production files under `skills/` in its fingerprint (`runtime/codex/candidate.ts:105–118`). Check `tests/runtime-boundaries.test.ts:10–47` and `tests/packaged-imports.test.ts:7–29`. Avoid a shared layer that imports either host, a new dependency on the user's installed modules or a cache that carries authorization between actions.

## Fixture and cost map

- **Timing and discovery.** Use `tests/stub-runner.ts:8–56` for counts and ordered failures, `tests/run.test.ts:30–71` for real child and inherited pipes, `tests/runtime-codex-rpc.test.ts:11–44` for expiry and late responses, `tests/runtime-codex-probe.test.ts:18–91` and `tests/desktop-caller.test.ts:20–49` for caller and process replacement. Reserve the disposable socket in `tests/writer-instance.test.ts:7–43` and custom CLI in `tests/planning-package.ts:11–55` for actual endpoint changes.
- **Publication.** Extend the existing packaged Git shim in `tests/ordinary-planning.ts:86–91,130–181` to lose an acknowledgement after a real docs push. Assert refs, tree contents and push counts independently. Reuse `tests/publish-commands.git.test.ts:113–160`, `tests/push.git.test.ts:92–155,190–246` and `tests/snapshot.git.test.ts:45–83` for hooks, movement, partial outcomes and failed readback.
- **Workers.** Extend `tests/crew-native-host.test.ts:67–112,198–216,268–369` with repeated identical inputs, late replies, one unresponsive worker and an old assignment. Borrow transfer cases from `tests/crew-launch-receipt.test.ts:45–96`. Count actual sends and check claims after interruption and transfer.
- **Validation.** Use `tests/doctor-file.test.ts:16–46` with `tests/context-fixture.ts` for mixed files, complete issues and escape attempts. Reuse `tests/codex-hooks.test.ts:52–106`, `tests/hook.test.ts:50–78` and `tests/record-readers.git.test.ts:92–99,154–171` for moves, deletion and joined metadata. Keep the private pilot grammar distinct.
- **Progress.** Use `tests/command-deps.ts:23–33` to record requests from both hosts. Cover no origin, stale tracking, pending edits, ambiguous names and missing frozen targets. Extend `tests/list-route.test.ts:9–16`, `tests/claude-published-status.test.ts:42–50` and `tests/record-readers.git.test.ts:174–252`. Retain protected-reader and published checks in `tests/context-stored-runtime.git.test.ts:340–356` and `tests/managed-status.test.ts:66–159`.

No new testing framework or general Git fixture is needed. Save comparable measurements in this spec's `research/phase-<id>/<date>-<subject>-measurements.md` with sanitized timing rows, following [prior measurement notes](../../fast-reliable-crews/research/phase-8/2026-12-18-8.5-measurements.md). Use call counts and independent outcomes in tests. Timing distributions belong in measurements.

## Decisions for design

Choose how to validate reusable endpoint selection and when to fall back, which publication and message facts survive a transfer, and which local report forms promise offline behavior. Keep recovery tied to actual evidence. Distinguish local checks, shared publication and installed acceptance in every release.
