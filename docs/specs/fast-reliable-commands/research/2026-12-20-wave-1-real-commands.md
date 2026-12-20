---
date: 2026-12-20
wave: 1
lens: implementation
slug: real-commands
brief: product-brief.md
---

# Where time and evidence are lost

*Immutable research for the [approved brief](../product-brief.md). Paths below start at `skills/spec/tools/` on e58b1544. The running package was 2.97.20. The separate support candidate changes planning line numbers.*

## Verified

**Plan publication.** The [original incident](2026-12-20-wave-0-command-waterfall.md) failed before dispatch. The entry inspects the package, identifies the author, checks the checkout and admits the writer before the first Git publication (`codex.ts:31–40,53–70`, `runtime/codex/ordinary-planning.ts:59–81`, `runtime/legacy-writer.ts:95–111`). Publication already selects only the caller (`runtime/codex/verify-session.ts:9–25`). Reducing the number of other sessions enumerated cannot fix this particular stall.

- The 36 recorded caller-only observations all succeeded and all read the Desktop caller twice. Median, nearest-rank p95 and maximum discovery times were 32.87, 986.28 and 1,223.76 ms. Connection and initialization took 0.61, 8.31 and 12.02 ms respectively. The 6,318.39 ms failed discovery was one of nine separate inventory observations. [Samples](2026-12-20-timings.json). An expired process and delayed pipe drain are different events in `core/run.ts:56–78`. The logs cannot attribute the internal delay to one of them.
- The [0.179.0 daemon](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/lib.rs#L344-L350) resolves the [default control socket](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-transport/src/transport/mod.rs#L52-L74) under the configured home. This Mac reports that path as a symlink to a per-user socket. The current CLI probe validates a running server, a normalized path and separate CLI and server versions (`runtime/codex/probe.ts:45–78,100–115`). The handshake checks the home, not both versions (`transport.ts:9–19`, `probe-rpc.ts:19–40`). A same-home reply alone cannot establish equivalence.
- The first read drops unloaded thread metadata. A second read occurs inside the Desktop process check (`scan.ts:15–22`, `decode.ts:43–61`, `desktop-caller.ts:19–71`). A complete scan may never see that caller. Retain the process and writable transcript checks across the observation and preserve the distinction between caller-only and complete inventory (`sessions/live.ts:74–89`).
- `commands/publish-docs.ts:13–37` can push a feature branch, land its document snapshot, merge it back and push again. On main, `publish/sync-main.ts:21–42` pins origin before `publish/push.ts:53–83` fetches again. That second fetch's result is ignored. `publish/publish.ts:34–54` can report rejection even when a reply was lost. Board publication in `commands/plan.ts:52–107` is a separate effect and may already have succeeded. Never replay it to repair a document send.

**Worker resume.** The original controller received “Delivery unconfirmed” after a resume attempt. This message is emitted after attempting `turn/start`, distinct from attaching to an unloaded thread (`runtime/codex/worker-message.ts:103–130`). On December 20 at about 15:45 Pacific, a follow-up using the installed read-only transport sent three concurrent `thread/read` requests without turns over one connection. Discovery took 31.1 ms. Connection took 1.4 ms. Two control reads matched their IDs in 2.7 and 9.5 ms. The affected worker alone timed out after 15,001.1 ms. Desktop could still read its earlier completed turn. No worker action was sent. This isolates the symptom to one target in this observation. It does not establish why the listener stopped or prove the original send failed. Private support case `support:bun-pr-unload-20261220`.

- `native-crew.ts:52–105,198–231` masks the failure reason on metadata reads. `ordinary-crew.ts:162–192` requests full inventory on resume. `ordinary-history.ts:9–46` verifies assignment history, but a later follow-up lacks a saved identity. `worker-start-native.ts:126–175` handles initial starts only. An idle or missing worker cannot prove non-delivery.
- A controller's `pr status` on a matching numbered feature branch can record a manual merge independently (`commands/pr/status.ts:16–35`, `pr/resolve.ts:35–70`, `plan/pr-sync.ts:129–142`). That write neither releases the babysitter claim nor marks a deployment verified. A `crew/…` continuation branch has different resolution. Keep delivery policy separate.

**File checks and progress.** A single file is accepted by `commands/doctor.ts:21–27`. Ordinary planning verifies the full session inventory each time. In a recording-runner check of today's 17 plan files, six requested local Git inputs and eleven did not. The earlier author used 16 separate validations. Product briefs and research lack substantive checks in `hooks/spec-file-check.ts:41–125`. Preserve containment, frozen-field checks, move and deletion feedback, and one result per path.

- Unpinned Codex local reads already skip discovery (`codex.ts:53–65`). Named status still enumerates plans in `commands/observe.ts:58–105`. Full published reads require origin, ownership and freshness checks (`commands/managed-status.ts:65–82,115–159`).
- An offline recording runner saw ordinary Claude status ask for origin even with a local hint and render an unavailable frozen plan as empty. The Codex local observer refused the same missing snapshot. See `commands/context.ts:125–166`, `context/request.ts:26–52`, `context/status-table.ts:25–27`, `plan/state-source.ts:29–34`. Table reads also fetch in `commands/list.ts:29–54`. Confirm the actual host routing and supported flags before changing semantics.

## Reuse

Use the installed planning fixture in `tests/ordinary-planning.ts:86–91,130–181`, transport and Desktop fixtures, `tests/crew-native-host.test.ts:268–369`, `tests/doctor-file.test.ts:16–46` and the two existing hook feedback paths. Reuse socket identity, the scoped observation model, existing Git push classifications and readback. The queued edit proof in `record/replay.ts:56–92` has its own operation identity. Never generalize it into automatic replay of an uncertain send.

## Neighbors

The graph reported four open neighbors. All are related, with no new prerequisite. Read current owners before changing shared functions.

- [Fast reliable crews](../../fast-reliable-crews/CLAUDE.md) already completed all five phase 6 tasks on the board. Keep its published-status exclusions and recovery checks.
- [Overseer delivery](../../overseer-delivery/CLAUDE.md) owns worker launch, scoped claims and ordinary scheduling. This work covers delivery evidence and the cost of commands.
- [Fast tests](../../fast-tests/CLAUDE.md) owns suite speed and setup. A slow test fixture is not the product timeout.
- [Safe to close](../../safe-to-close/CLAUDE.md) owns the final publication verdict. Consume its evidence without changing that policy.

Keep [worker fairness](../../overseers-never-stall/seed.md) and [partial PR policy](../../ship-completed-phases/CLAUDE.md) separate.

## Still open

What evidence safely eliminates discovery on the common path without weakening installed, custom or replaced endpoints? Which receipts can settle a later worker turn or a lost publication reply? How can ordinary local progress stay accurate with no network while published reports retain their checks? These questions drive the next wave.
