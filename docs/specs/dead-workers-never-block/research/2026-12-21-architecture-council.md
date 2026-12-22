---
date: 2026-12-21
lens: architecture
slug: architecture-council
brief: product-brief.md
---

# Architecture council — clean architecture, patterns and events

*Source of record — do not edit.* Paths start at `skills/spec/tools/`. Five designers worked separately from one brief: clean architecture, event-driven, domain modelling, Linus Torvalds, legacy refactoring. They read code and ran nothing. Lines marked ✓ were reread by the author.

## All five agree
- One pure decision answers running, ended or unknown, with a reason, computed on every read and never stored. Delivery is a separate answer that never affects capacity.
- One stored fact, "this launch was replaced", created once beside the pickup evidence. It cannot go inside that file because `requestContinuation` replaces its content (`crew/pickup-evidence.ts:24-39` ✓).
- The evidence filename hashes folder, branch, head and progress (`pickup-evidence.ts:13-17` ✓). A late worker cannot rebuild it once the row is gone, so the fact is found by worker id.
- Signals mean "look again". The coordinator already merges hints and rechecks on 20 s and 60 s timers (`crew/coordinator.ts:76-78,97-98`).
- Refused: a stored "worker died" event, an event bus, event sourcing. A killed process announces nothing, and older versions would change state without writing events.

## Points only some raised
- **Rows are history, not holds** (clean architecture, refactoring). Without this the 38 orphan rows stay unknown and the first release frees nobody. The event designer reached the same goal with a full read of the job and session lists.
- **Refuse expiring leases with heartbeats** (clean architecture, refactoring). A sleeping Mac or a long test looks dead, and two workers then share a folder.
- **Count tries from the replaced facts** (event, clean architecture, refactoring) instead of a stored counter.
- **The list that marks work busy also makes dependents wait** (`commands/crew/targeted-launch.ts:119` ✓ into `crew/pick.ts:81-91`). Split it before rows stop counting.
- **Dead sessions are dropped silently** (`sessions/proc-starts.ts:61` ✓), so callers see only absence.
- **Old locks may never be provable.** They store no process group. New lock details need a filename that does not start with `workspace.legacy-` (`workspaces/coordination.ts:70-85` ✓).

## Resolved by the author
- Launch key in the brief: three wanted it, two did not need it. Left out. The plugin already knows the caller's session id, and a launch with no saved worker id stays held.
- Claims move with reservations in one phase, not last.
- A signal handler that releases locks would not have helped. Git runs through a synchronous call (`core/run.ts:70` ✓), so no handler runs while it hangs.
