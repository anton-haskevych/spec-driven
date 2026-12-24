---
kind: domain
applies-to: [phase 4, 4a, 5, 7]
created: 2026-12-23T22:21:43-08:00
---

# What phase 1 prepared for a cloud launch, and what it left open

**There already** (`skills/spec/tools/`):
- `admit(crews, by, { …, cloud: true })` gives the row its id, its branch name and no slot. `fullCrew` never stops one. There is no limit on cloud workers (`decision-cloud-workers-have-no-limit.md`).
- `arrived` writes the host's id to `cloud.session`. A row that left is over, so a launch that stops after its claim needs no undo of its own.
- `tests/simulator/cloud.ts` puts a cloud worker beside the crews (`workerInTheCloud`). Its cloud host throws until a story does that, and the hosts in
  `crew-fake-deps.ts` and `lane-world.ts` always throw. A test that wants a cloud sets `deps.hosts["claude-cloud"]`.

**Done with the launch (phase 4):** the places above are filled. `launchPorts.place` still refuses a cloud worker, and `commands/crew/crew-workers.ts` picks the
cloud's steps for it. Only `crew/cloud-observer.ts` says "absent", after 15 minutes, so the two minutes in `worker-life.ts` and `worker-liveness.ts` stay as they are.

- A cloud claim whose row is gone is never freed by itself. `crew give-up` frees it on the user's word. That is on purpose.
