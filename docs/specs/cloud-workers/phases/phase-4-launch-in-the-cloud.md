# Phase 4 — One worker in the cloud, when you ask

**Goal:** crew launch execute with --cloud starts a phase in the cloud, and its pushes are seen here.

**Outcome:** you tell your overseer "run this in the cloud" and the phase gets built there, with your Mac free and its last push on your board. Without those words nothing changes.

**Files to touch:**
- skills/spec/tools/runtime/claude/cloud-host.ts (new), crew/cloud-observer.ts (new), crew/actions/launch-cloud.ts (new)
- skills/spec/tools/runtime/claude/weekly-limit.ts (new), tests/runtime-boundaries.test.ts
- skills/spec/tools/commands/crew/launch-request.ts, launch-worker.ts, second-look.ts, start-check.ts, worker-hosts.ts
- skills/spec/tools/crew/machine.ts, crew/launch-ports.ts, crew/prepare-worker.ts, crew/wait-shared.ts
- skills/spec/tools/sync/keep-current.ts, hub/schema.ts, hub/change.ts, hub/open.ts, playbook/settings.ts
- tests/simulator/
- skills/spec/oversee-crew.md, README.md

## Implementation guidance

Follow `technical.md` → *Hosts*, *Launch* and *Older plugins*. The danger is a phase built twice, so extend the simulator
before the host: lost starts, silence, late commits, a closed overseer.

The claim is taken for the worker by the launch, and every step of it has its own way back. The host only starts and writes: what
became of the worker is read from the tips that the sync saved. Take the files of phases 2 and 3 out of `knip.jsonc`.

Phase 4a is built at the same time in another folder. This phase owns starting and hearing: `launch-cloud.ts`, `cloud-observer.ts`,
`sync/`. In the simulator it adds starts, pushes and silence. Phase 4a owns `actions/tick.ts` and everything after a push was read.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
