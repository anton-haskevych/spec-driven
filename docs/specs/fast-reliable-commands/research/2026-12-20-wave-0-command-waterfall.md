---
date: 2026-12-20
wave: 0
lens: inherited
from: 2026-12-20-overseer-coordination-and-command-timeouts
slug: command-waterfall
---

# Where command time goes

*Inherited December 20 measurements. macOS arm64, 10 cores, Bun 1.5.0, Codex CLI and app server 0.179.0, spec-driven 2.97.20 at a58fd4d7. No live publication, worker send or application change was used for these timing experiments.*

## Verified incident

At 13:36:59.198–13:37:06.330 Pacific the author attempted to publish the completed spec. The outer tool recorded 7.126 seconds. It returned `native entry: codex app-server daemon version exited 143 · timed out after 3000 ms`. The plan was already published. Remote main had only the brief and research. Inspection places this failure **before** writer admission and Git publication. No evidence identifies which internal instruction inside the CLI stalled.

Five-second machine samples across that interval show roughly 5.0–7.2 cores busy, a memory indicator near 60% and unchanged swap. These coarse readings neither establish CPU exhaustion nor rule out short stalls. A separate read-only inventory replay hit the same error before it started inventory. It spent 404.60 ms inspecting assets and 6,318.39 ms inside the version runner, 6,723.15 ms in all. Do not attribute those component times to the original incident.

## Observed waterfall

Paths start at `skills/spec/tools/`. Follow the installed caller. A read-only or crew entry may take a different path.

| Step | Source and limit | Observation |
|---|---|---|
| Launch and imports | `codex.ts:1–22,53–68` | Simple local status, resume and list have an early path. A protected planning request loads the package. |
| Package identity | `runtime/codex/candidate.ts:68–120` | Checks required assets, walks files, resolves and reads them and fingerprints the package. Includes more than the requested command. |
| Select the caller | `runtime/codex/ordinary-planning.ts:59–81`, `verify-session.ts:9–55` in the same folder | Publication already asks for only the caller. Per-file doctor is outside that list. |
| Discover server | `runtime/codex/probe.ts:45–72`, `core/run.ts:56–76` | Three seconds for the CLI process. The async runner waits for exit and both output streams. The deadline does not bound observed wall time. |
| Inside Codex | [version](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/lib.rs#L738-L749), [socket](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/client.rs#L25-L60), [output](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/lib.rs#L1221-L1246), [managed binary](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/managed_install.rs#L137-L150) | Reads settings, probes and initializes the socket under a two-second inner deadline, checks the running backend, invokes another executable for version metadata. Version bypasses the lifecycle lock. |
| Connect again | `runtime/codex/probe-rpc.ts:19–42,54–62,97–110` | The plugin opens the socket again. Open and each request have separate deadlines. Check expected home. Inventory, when needed, has a ten-second budget, at most 20 pages and 200 serial reads in `scan.ts:24–52`. |
| Prove Desktop caller | `runtime/codex/desktop-caller.ts:19–71` | Here the daemon reports this chat as not loaded. Inspect parent via ps, read the same thread again, verify the Desktop process has the correct file open for writing via lsof, then recheck parent. Limits of one second per ps call and 1.5 seconds for lsof. |
| Publish | `runtime/legacy-writer.ts:95–110`, `commands/publish-docs.ts:13–25`, `publish/sync-main.ts:21–33`, `publish/push.ts:53–75` | This stage was never reached by the failed call. Profile its Git operations separately in a disposable origin. Check duplication between pinning the remote tip and fetching it again before push. |

## Measured comparisons

The [sanitized raw samples](2026-12-20-timings.json) contain no thread IDs, file paths, process IDs or message bodies. Times are milliseconds. Use the nearest-rank percentile, sorted element at ceil(n × p) with one-based indexing. Rows are separate runs. Do not add percentiles from different runs.

| Experiment | Samples | Median | p95 | Maximum |
|---|---:|---:|---:|---:|
| Reference, full package inspection and caller verification | 30 | 111.87 | 137.83 | 143.16 |
| Same inspection, direct connection and native file check | 30 | 48.47 | 59.02 | 72.28 |
| Warm package within one process plus direct and native checks | 30 | 6.24 | 13.18 | 39.38 |
| Separate reference run with lsof | 25 | 121.22 | 137.90 | 139.04 |
| Direct connection and one caller read, still using lsof | 25 | 90.27 | 108.52 | 109.72 |
| Warm package, direct connection and lsof | 25 | 50.99 | 86.69 | 156.81 |

The 30-sample sets are interleaved. All verified this caller. The 94% difference is a warm preflight experiment only. These timings exclude cold Bun imports, dispatch, project work and Git. The 25-sample warm path had a worse maximum than its reference. No prototype established equivalent protection under process replacement or hostile inputs.

### Reproduction and interpretation

- `currentCalls` has 36 caller-only and nine inventory observations using installed `inspectCandidate`, `commandSessions`, `probeCodex` and read-only transport. Instrument runner boundaries with a monotonic clock. Each `times` tuple is step name, relative start, duration. One of the nine failed before the first plugin RPC. A separate successful caller-only run spent 1,223.76 ms in discovery and 0.48 ms connecting afterwards.
- `pairs` compares 72 new CLI version invocations with concurrent direct connections and one metadata read of the current thread. `at` and process identifiers were removed. `parallel` includes initialization and read, `exit` is the CLI exit offset, and `cpu` is Bun process resource time in microseconds. Medians were 3.11 ms and 31.85 ms respectively. No paired timeout occurred. These measurements cannot reveal exactly which internal CLI operation blocked during the earlier stall.
- `comparison` and `nativeRows` rotate order within each group. Re-discover the configured endpoint once for the experiment, record symlink and socket identity with `writer-instance.ts`, validate the expected home on a **new** connection and read the caller once without turns. Reuse that response only inside this observation. Retain current process and root checks. Batch rows reuse package inspection within the same process. Never cache authority between actions.
- The macOS experiment compared a writable descriptor's device and inode to the current session file. A different file was a negative control. Median 0.12 ms versus 39.43 ms for lsof. [Apple's header](https://github.com/apple-oss-distributions/xnu/blob/main/libsyscall/wrappers/libproc/libproc.h) describes private interfaces. Verify portability, permission errors, descriptor reuse, PID changes, path replacement and conservative fallback before considering it for production.
- `launchStats` measures 22 fresh launches of each of seven read-only commands, rotating order. Median 13.10 ms for empty Bun, 77.11 ms for Bun importing the entry and 118.67 ms for the assets command including imports. CLI version and managed version alone were about 15 ms each. These totals overlap.
- Sixteen per-file doctor calls were made during the earlier research and creation stages. Compare batch validation against the same files, issues and exit behavior. Check the real caller under idle and naturally busy conditions. Retain the existing [measurement conventions](../../fast-reliable-crews/phases/phase-6-faster-reads.md).

## Separate timeout after dispatch

An ordinary PR worker completed at 14:40:28.255 Pacific. Its controller's resume request ran from 14:41:26.864 to 14:41:43.686. A daemon log recorded listener teardown at 14:41:28.262 with no active turn. Nineteen probes for a different caller succeeded during that interval. This supports investigating a thread-specific unload race. It does not show whether the turn was accepted.

`runtime/codex/worker-message.ts:103–130` returns the specific unconfirmed delivery error after attempting turn/start. `pickup-native.ts:17–20` sets a 15-second request limit. `native-crew.ts:52–58` loses the underlying error when a worker read fails. Preserve assignment and claim. Reconcile the original operation before any potential resend. Missing history alone is inconclusive.

## Still open

Separate spawn, first-byte, socket, PID lookup, managed executable, cancellation and stream drain times under load. Compare end-to-end ordinary commands on the same project data. Test late replies, replacement, missing or changed package, unloaded thread and competing ownership. Distinguish a proved pre-dispatch failure, a definitive refusal and an unknown outcome. The observed results justify testing fewer launches. They do not establish the need for a persistent service.
