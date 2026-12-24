---
kind: domain
applies-to: [phase 4, 4a, 5, 7]
created: 2026-12-23T22:21:43-08:00
---

# What phase 1 prepared for a cloud launch, and what it left open

**There already** (`skills/spec/tools/`):
- `admit(crews, by, { …, cloud: true })` gives the row its id, its branch name and no slot. `fullCrew` never stops one. There is no limit on cloud workers (`decision-cloud-workers-have-no-limit.md`).
- `arrived` writes the host's id to `cloud.session`. A row that left is over, so a launch that stops after its claim needs no undo of its own.
- `runtime/claude/cloud-host.ts` is a stand-in that starts nobody and answers "unknown". Replace what is in it.
- `tests/simulator/cloud.ts` puts a cloud worker beside the crews (`workerInTheCloud`). Its cloud host throws until a story does that, and the hosts in
  `crew-fake-deps.ts` and `lane-world.ts` always throw. A test that wants a cloud sets `deps.hosts["claude-cloud"]`.

**Has to change with the launch:**
- `launchPorts.place` refuses a cloud worker, so nobody starts one with a local request by mistake.
- A start on its way counts as "just starting" for two minutes (`worker-liveness.ts`), and `afterStartLookup` gives it up after two (`worker-life.ts`). The plan says fifteen.
- A cloud claim whose row is gone is never freed by itself. `crew give-up` frees it on the user's word. That is on purpose.
- `hostIn` takes `hosts["claude-cloud"]` whatever Claude folder the row names. The adapter has to use the folder in `launch.home`.
