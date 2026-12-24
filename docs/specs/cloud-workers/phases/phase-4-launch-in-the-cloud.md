# Phase 4 — One worker in the cloud, when you ask

**Goal:** crew launch execute with --cloud runs a phase in the cloud from claim to finished.

**Outcome:** you tell your overseer "run this in the cloud" and the phase gets built there, with its progress on your board and your Mac free. Without those words nothing changes.

**Files to touch:**
- skills/spec/tools/runtime/claude/cloud-host.ts (new), runtime/liveness.ts
- skills/spec/tools/commands/crew/launch-request.ts, launch-worker.ts, tick-crew.ts
- skills/spec/tools/crew/rules/slots.ts, crew/ended-work.ts
- tests/simulator/
- skills/spec/oversee-crew.md, README.md

## Implementation guidance

Follow `technical.md` → *The cloud host*, *Launch* and *Tick*. The danger is a phase built twice, so extend the simulator before
the host: lost starts, silence, late commits, a closed overseer.

Every step of the tick must be safe to repeat. The claim is taken for the worker by the launch. The release raises the oldest
plugin version that may write, because an older one can't read a cloud row.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
