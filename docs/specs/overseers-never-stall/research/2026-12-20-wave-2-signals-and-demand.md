---
date: 2026-12-20
wave: 2
lens: implementation
slug: signals-and-demand
brief: product-brief.md
---

# Signals and eligible demand

*Immutable research for the [approved brief](../product-brief.md). Paths start at `skills/spec/tools/` unless otherwise stated.*

## Verified

Three distinct transitions matter. A worker changes state. A waiter notices it. Someone with current authority performs a scheduling decision. The first two can succeed while the last is refused.

- `crew/pick.ts:54–91` filters work by scope, unanswered questions, dependencies and lanes. `commands/crew/readiness.ts:137–149` limits the preview to the smaller of local and machine capacity. At saturation a zero-pick preview cannot distinguish missing work from missing capacity. `commands/crew/launch-session.ts:92–104` represents both limits as full. Neither the roster nor a string match identifies eligible demand.
- `crew/wait-board.ts:13–59,77–107` can observe questions, handoffs, completions, PR records and remote claims. Two simulated specs in the same checkout issued identical origin advertisements and filtered them differently. A remote review or deployment may change before any board update. `ready/refs.ts:15–31` can also depend on a spec outside the watched set.
- Codex 0.179.0 [broadcasts status changes](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server/src/thread_status.rs#L805-L826). The existing `runtime/codex/probe-rpc.ts` handles method frames and disconnects. The [server protocol](https://learn.chatgpt.com/docs/app-server) distinguishes reading a thread from subscribing to its turns. Do not attach another writer to monitor one.
- [Codex background hooks](https://learn.chatgpt.com/docs/hooks#how-background-hooks-run) cannot start a new idle turn. [Claude Code hooks](https://code.claude.com/docs/en/hooks) support waking a live session via `asyncRewake`. Neither establishes independent scheduling after the UI goes away. Ordinary shell wait behavior is in `skills/spec/native-entry.md:150` and `skills/spec/oversee-crew.md:49–64,132–144`.
- The plugin replaces files by rename in `core/session-state.ts:15–20`. A [directory watcher](https://bun.sh/guides/read-file/watch) can hint that a file changed. Notifications can be [combined or lost](https://developer.apple.com/library/archive/documentation/Darwin/Conceptual/FSEvents_ProgGuide/UsingtheFSEventsFramework/UsingtheFSEventsFramework.html). The persisted facts must survive a listener gap.

## Reuse

The controller revision in `crew/run-state.ts:102–122` changes on handoff, while pause can leave the revision unchanged. `crew/background-admission.ts:34–51` gives the run a stable generation. `crew/wait-state.ts:9–24` compares handled facts. `page/refresh.ts:23–47` separates cheap change checks from expensive refreshes. Copy the separation, without running the board page or its write endpoints.

## Still open

The next checks need real completion events, a missed notification, a scheduler running after its originating turn ends and five competing processes. Test an unused opportunity separately from any attempt that might already have reached a host.
