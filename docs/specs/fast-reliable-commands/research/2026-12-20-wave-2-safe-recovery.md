---
date: 2026-12-20
wave: 2
lens: implementation
slug: safe-recovery
brief: product-brief.md
---

# What a timeout proves

*Immutable follow-up to [wave 1](2026-12-20-wave-1-real-commands.md). Plugin references start at `skills/spec/tools/` on e58b1544. Replays used Bun 1.5.0 and the installed 2.97.20 handlers.*

## Verified

### Startup and timing

GitHub's tagged file has different line numbering from the text extraction in wave 1. The [daemon constructor at lines 371–394](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/lib.rs#L371-L394) uses the [control socket relative to the resolved home](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-transport/src/transport/mod.rs#L55-L80). A custom listener is also possible. The [version probe](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/client.rs#L34-L74) gets server identity from the handshake. The [lifecycle command](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/lib.rs#L1221-L1246) separately gets the executing CLI build and the managed executable version. Only the first two versions are required by this plugin. A handshake cannot supply the CLI version. An earlier thread's creator version is a different fact.

- Ordinary publication consumes caller and checkout evidence. Managed operations bind the whole daemon tuple in `runtime/codex/active-observation.ts:49–77`, `active-capture.ts:148–186` and `launch-witness.ts:140–168`. Preserve those paths. Do not silently substitute the default socket when a custom CLI selected another one, synthesize a version or send through a replacement endpoint.
- A safe comparison can retain CLI selection once per unchanged installation and daemon instance, recheck link and target with `runtime/codex/writer-instance.ts:5–14`, verify a fresh connection and caller for every action, and invalidate on changed inputs. Prove equivalence for endpoint selection before reusing any discovery across invocations. Unproven cases keep the existing selector. A missing or incompatible client, wrong home or active writer conflict remains a real refusal. `tests/planning-package.ts:11–55` includes unequal versions and a custom socket with only home in the handshake.
- A disposable runner experiment separated elapsed time from child exit. With a 100 ms deadline, an immediate print completed in 5 ms, a slow child terminated at 101 ms with code 143, and a successful shell whose descendant retained its output pipe completed in 512 ms with exit zero. With both a slow child and that pipe, three runs took 519, 516 and 508 ms, each returning code 143 and the 100 ms deadline. The shell launched a background process that wrote after half a second, then replaced itself with a one-second sleep. This demonstrates the `Promise.all` behavior in `core/run.ts:56–78`. No evidence ties that exact cause to the historical CLI stall.

### Publication after a lost acknowledgement

Replayed `commands/publish-docs.ts:13–37` against a disposable bare file origin with main as the default, a single committed plan and no board writes. The recording runner delegated every real Git call except the named faults. This covers the shared publication handler, excluding native preflight.

| Run | Observed result | Independent bare origin check |
|---|---|---|
| Ordinary save | 21 Git calls including two fetches and one push | The expected commit was main |
| Replace a successful push response with a timeout | The command reported a failed push | The expected commit was main. After an independent author advanced main, the exact commit remained an ancestor and the document still matched. No repeat send. |
| Refuse before executing the push after the peer advance | Sync merged the peer's change and the push reported an error | Main stayed at the peer's commit. The local merge must be preserved. |

`publish/snapshot.ts:39–65,88–125` pins a specific tip and knows snapshot ancestry. `publish/managed-lane.ts:212–243` reconciles an exact attempt. `core/remote-push.ts:4–39` distinguishes refusal and uncertainty. Keep ordinary pre-push hooks, scope, code-on-main checks, concurrent movement and deletes intact. A feature push and its subsequent document merge have different destinations and evidence. The commit's presence establishes a past effect. A later edit can change what is current. A failed readback or missing history cannot authorize a second send.

### A stopped worker

- `runtime/codex/worker-message.ts:103–130` verifies the original handle and current turns. Connection or eligibility failure precedes the new message. `thread/resume` can attach a writer before any new turn. A successful local frame send precedes server acknowledgement (`probe-rpc.ts:73–126`). Closing the socket only closes the client. `tests/crew-native-host.test.ts:315–348` demonstrates refusal before `turn/start`.
- A resume acknowledges a new turn. A steer acknowledges the existing turn. Repeated identical inputs are valid (`tests/crew-native-host.test.ts:89–104`). Text alone, a previously completed turn, an unloaded listener or a partial page cannot settle the latest attempt. Check the original assignment, controller revision and exact new turn or input evidence across reconnect and transfer. Use `ordinary-history.ts:9–46`, `worker-handoff.ts:27–46`, `worker-pages.ts:8–29` and the controller revision in `crew/run-state.ts:102–122`.
- For the wave 1 case, the original controller subsequently confirmed a matching manual merge, 21 merged groups and all 86 tasks published through independent supported paths. The original babysitter still held the PR claim. `crew/close-out-run.ts:54` and `crew/close-out.ts:39–40` keep that worker waiting. Its assignment predates any future follow-up receipt. A merged PR proves neither worker shutdown nor claim release. Keep unresolved work held, preserve the exact cause and allow unrelated decisions to proceed. No daemon restart, force removal or speculative resend was tested.

### Progress reads

`runtime/codex/ordinary-context.ts:57–95` chooses local reports and may read a newer cached default branch with a notice. Pinned structured observation in `runtime/codex/observe.ts:34–56` can refresh origin without querying the daemon. Claude ordinary status consumes a context pack. Its trailing local flag is not a documented offline guarantee. The shared board explicitly supports local reads. `commands/list.ts:19–54` currently strips that flag for tables and `tests/list-route.test.ts:9–16` records this behavior. Keep existing live defaults clear. A missing board for a frozen plan must never appear as zero progress. Preserve warning text and result shape for stale and queued work, ambiguous names, missing origin and protected readers. See `tests/record-readers.git.test.ts:174–252` and `tests/context-stored-runtime.git.test.ts:340–356`.

## Reuse and remaining limits

Move only verified evidence across a single decision. Measure ordinary commands on the same data before and after each change, including child counts, end-to-end median and tail, timeouts, fallback frequency and actual results. Separate injected failures from naturally busy observations. Keep the accepted operation and any existing receipts authoritative after a restart. No benchmark needs live publication, an agent message or a shared-service restart.

The original CLI's internal stall, the listener race and the benefit of a persistent service remain unproven. The work can proceed without assuming any of them. Preserve unknown outcomes when older evidence cannot distinguish a late reply from a lost action.
