# Implementation contracts

**Simplification is a delivery requirement.** Keep the ordinary request and both host workflows. Reuse existing evidence and remove duplicated decisions, reads and prompts. Retain independent review, testing, ownership and publication guarantees. No new model-facing command, summary file, daemon or parallel scheduler. The [reference](implementation-reference.md) preserves detailed contracts by decision. Read the section relevant to the work.

## 1. Count current work, preserve history

### Decision for old Claude launches

Count covered executions once. A reservation holds a target and slot before dispatch. A known terminal historical job can cost no slot while an unresolved ownership conflict still blocks its own target. A lost reply can still mean a worker is running. Account for uncovered live and uncertain work across both hosts. Keep the six-worker cap, lower crew limits and separate babysitter capacity. Unrelated historical folders cannot be prerequisites for launch.

Use the native roster for its own host and verified metadata for cross-host capacity. Codex must never invoke Claude for discovery or control. Preserve run identity, current holders, checkout scope, independent execution and remote arbitration. [Evidence and authority](implementation-reference.md#1-count-current-work-preserve-history) define the mixed-host cases.

A full machine report names the charged assignments with their observed states and available timestamps. An empty queue alone leaves resumption unresolved. A retained terminal Claude receipt can carry `endedLaunchKey` equal to its own launch key. It keeps the target protected and cannot authorize pickup or claim. The [admission decision](ledger/decision-ordinary-admission.md) covers the separation from delivery.

## 2. One view and one revision

Use the shipped `plan show` and `plan revise` path for authorized changes. The shared record owns joined tasks, assignment status, evidence, gates and priority. Preserve file-backed plans. Check the exact preview against current inputs, including ticks that leave the plan version unchanged. Confirm publication independently of the local queue. Recover a lost reply without recreating tasks. Keep historical IDs, questions, incoming waits and approval requirements. See [revision semantics and recovery](implementation-reference.md#2-one-view-and-one-revision).

## 3. One readiness calculation

Preview uses the same eligibility, preference, lane, capacity and ownership decisions as ordinary execution on read-only inputs. Keep launch-time revalidation. Report first picks and the first real obstacle with the smallest correction. Separate a normal wait from a release cycle or genuinely unknown evidence. The preview must leave claims, reservations, worktrees, plan notices and PR records untouched. See [selection and dependency cases](implementation-reference.md#3-one-readiness-calculation).

The existing order report includes the named crew prediction. Plan creation returns it alongside the saved draft. Plan views and revision previews expose `readiness` as advice. Save and recovery use only the checked proposal. Preview projects all affected plans together, while the real tick refreshes publication and assignment evidence. Live results can change after observation.

## 4. Reliable parallel startup and crew monitoring

[Group C order](phases/phase-4-parallel-worker-startup.md#group-c-implementation) is **4a → 4b → 4e → 4c → 4d**. Group B can run 3 independently when free. Keep [4f](phases/phase-4f-wake-the-wait-early-on-relevant-changes.md) out of execution and release. Host adapters report facts. Shared policy decides. The existing wait observes and tick acts. Integrate B and C through the real callers. See [responsibilities](implementation-reference.md#responsibilities).

### Admission and pickup

A verified worker may start alongside another reservation for independent work. Serialize conflicting writes, recheck current identity and preserve exclusive writer transitions. Only retry a known transient failure before entry. Avoid duplicate placement, enrollment and publication. Run required startup checks before claiming where the project requires it. A claim’s best-effort save cannot substitute for required hooks. Scope reads to the target and competing work. Keep full checks when global evidence matters. See [admission and pickup](implementation-reference.md#admission-and-pickup).

### Completion and recovery

Use assignment identity, actual work and ownership. Leave completed Codex chats alone. Keep existing Claude behavior. The ordinary tick handles three situations.

- Recover a proven pre-claim stop without a handoff. Retire that attempt and admit one replacement when eligible.
- Accept steering in the same bound turn. Never treat it as a new owner or gate approval. Continue from verified published work after release, even after unload. Missing terminal data alone proves nothing.
- Preserve dirty or unpublished work. Resume from verified checkpoints only after the old writer is known to have stopped. Reconcile interrupted bookkeeping without duplicate sends or deleting a successor's reservation. Keep other lanes moving.

See [outcomes and restart cases](implementation-reference.md#completion-and-recovery) and [the actual incidents](research/phase-4/2026-12-17-worker-brief-and-recovery.md#what-stopped-the-next-worker).

### One active wait

Use one polling wait. Sample on entry and restart, then check local changes every 20 seconds and remote changes every 60 seconds by default. Wake once for a new actionable fact. Treat sustained observation loss explicitly. Check every expected phase, outstanding PR and unpublished change before finishing. [Polling and completion](implementation-reference.md#one-active-wait) covers timing, overrides and failure cases.

The wait accepts `--interval`, `--remote-interval` and `--timeout`. A failed read gets a retry at the local interval within the deadline. A sustained failure returns `Observation unavailable`. Tick records the changes it handled in the run after successful close-out. See the [decision](ledger/decision-verified-crew-progress.md).

### Worker context

Deliver the full relevant assignment once. Preserve live obligations, safety constraints and handoffs independently of stable references. Include every required source, expanding to full text when needed. If a tool shortens a result, recover the missing part from that same result. Refresh only affected inputs. Keep full inline access for restricted workers. See [delivery requirements](implementation-reference.md#worker-context) and the [inventory example](research/phase-4/2026-12-17-worker-brief-and-recovery.md#what-inventory-needed).
