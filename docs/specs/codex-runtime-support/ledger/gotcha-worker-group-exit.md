---
kind: gotcha
applies-to: [phase 3f, phase 3h, phase 6]
created: 2026-12-13T15:32:00-08:00
---

# A successful foreground command can leave its process group unverified

On Codex 0.177.4 the [pipe waiter](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/utils/pty/src/pipe.rs#L240-L257) and [PTY waiter](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/utils/pty/src/pty.rs#L384-L398) report leader exit. A [group cleanup attempt](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/utils/pty/src/process.rs#L210-L218) provides no positive group exit result. Even a non-detached child may outlive the leader. The [terminal manager](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/src/unified_exec/process_manager.rs#L1880-L1896) omits exited leaders and the [server](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/request_processors/thread_processor.rs#L2590-L2616) returns no OS PID. The PTY process ID cannot identify an OS group.

Keep the reservation until independent evidence covers every owned command and helper. One independently observed finite process tree cannot cover arbitrary plugin or test commands. Recovering issued work after restart needs the original binding and fresh absence checks.

The [archive API](https://developers.openai.com/codex/app-server/) can succeed while descendant archives fail. Its terminal list needs a loaded thread. Verify the live terminal snapshot before archive, bind it to the exact unchanged history and recheck archive and process evidence before removing the reservation. Never resume an uncertain archive to check it.

## Bounded evidence on Darwin

A [disposable reproduction](../research/phase-3f/2026-12-13-positive-results.md) observed the original process group after leader exit and again after the reparented child exited. Use the kernel group selector with a real output buffer. Require the group present while the independent leader identity matches and a successful zero-byte read after exit. The direct parent image path can be unavailable even when the kernel supplies its start time, PID and PGID. Pin that same parent from both roles and verify the Bun executable itself. This only covers an exercise that stays in its process groups.
