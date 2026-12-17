---
date: 2026-12-16
wave: 2
lens: implementation
slug: ownership-and-slots
brief: product-brief.md
---

# Phase 1 · What claims and reservations actually protect

Paths start at `skills/spec/tools/`. These isolated probes used the production functions at 2.93.4 with disposable state and fake host responses. They made no real assignment and ran no Claude executable.

## Verified

`admitBackground` runs before placement. The following results use `tests/crew-fake-deps.ts:24–38`, automatic enrollment, one synthetic execute request and separate temporary machines. The two pre-enrolled controls use `tests/machine-fixture.ts`.

| Fixture | Result before placement |
|---|---|
| Empty machine, Codex or Claude | Reserved one slot |
| Fresh Codex with one unrelated valid Claude claim | Machine participation unverified |
| Fresh Claude with one unrelated valid Codex claim | Same refusal |
| Both sources already enrolled, Claude claim on unrelated or requested phase | Slot reserved in both cases |
| One prior Claude launch with no matching job, fresh Codex | Machine participation unverified |
| Same launch, both sources enrolled | Worker capacity unverified |
| Claude with five matching working jobs, then six | Sixth accepted, seventh refused |

**Ownership.** A slot does not grant a claim. `runtime/legacy-writer.ts:17–31` checks writer compatibility and malformed claims. Automatic picking filters occupied rows. Placement checks the tree and the worker takes its claim separately. Direct launch and named relaunch can skip the fresh ready list. See `board/claim-index.ts:9–11`, `commands/crew/launch.ts:13–22`, `commands/crew/tick.ts:121–124`, `trees/find.ts:28–29,57–66` and `commands/claim.ts:97–116`.

**A limit on subtraction.** In a fake Codex session with a Claude holder and an existing tree, a matching process yielded a live claim. A missing session directory or failed process listing yielded a successful partial read, a replaceable closed claim and a takeover verdict for the missing Claude controller. An unseen Codex holder stayed unknown. A malformed session file produced an explicit failure. These are classification results, not evidence that a live takeover occurred. See `sessions/live.ts:71–101`, `sessions/proc-starts.ts:15–25`, `claims/rules.ts:38–48`, `claims/inactive-status.ts:8–10` and `crew/overseer.ts:11–21`. Preserve a contested target on incomplete evidence, including when the holder changes during a check.

**Capacity.** Before `b92f5c1f`, the Claude launch path sampled its roster and wrote a launch row after a successful send. The same row format survives today. Both crew paths now reserve before placement, persist uncertainty before dispatch and bind a receipt before writing the launch row. Close-out releases before removing the row. A row with no reservation can therefore have different histories. See `commands/crew/launch-session.ts:55–94`, `crew/background-admission.ts:80–137`, `commands/crew/tick.ts:101–116` and `crew/run-state.ts:17–21,50–67`.

## Reuse

- Count occupied slots and protect duplicate targets with the existing lock and reservations in `crew/managed-run-capacity.ts:14–46`, `crew/reservations.ts:119–152` and `crew/worker-authority.ts:134–164`. A claim does not count as an execute worker. Today the membership comparison also includes claims, so exclude unrelated churn only when target checks still hold at the write.
- Use the existing stricter process check at `sessions/proc-starts.ts:40–75` for ownership evidence where needed. It cannot establish background job completion. [Prior probes](../../oversee-crew-spec/research/phase-1/2026-10-12-1.0-probes.md) observed a worker coming back with the same identity after losing its process.

## Still open

First use must distinguish historical work from live or uncertain assignments. A machine with no index is different from a verified empty roster. [Wave 3](2026-12-16-wave-3-compatibility.md) sets the acceptance boundary and the remaining evidence gap.
