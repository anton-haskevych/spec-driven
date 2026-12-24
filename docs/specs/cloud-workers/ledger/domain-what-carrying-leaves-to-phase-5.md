---
kind: domain
applies-to: [phase 4, 5]
created: 2026-12-23T23:34:47-08:00
---

# What carrying does already, and where phases 4 and 5 plug in

- **To end a worker, set `cloud.closing = { by }`** (a time). The next tick lands its last push, keeps its last words and ends it. Phase 5 adds `why`. While
  it is set, nobody writes to the worker and no person is asked. A folder with edits in the way, a PR in review or a release hold still makes it wait.
- **A parked worker gets no step yet.** `nextCloudStep` passes it over. Phase 5 adds a row for `report.state.kind === "parked"` below "land".
- **Messages:** `tell(ports, message, also)` saves whatever `also` adds in the same step. A message that never arrived gives back only its entry in `returned`.
  `afterLostMessage` is the place for anything else phase 5 saves with one. The digest in `input` has to differ per message.
- **The tip** is read with one `ls-remote` per worker and tick (`cloud-ports.ts` → `readBranch`). Phase 4 saves tips and can hand them in there.
- **A row needs** `base`, `branch`, `cwd` and `cloud.branch`. Without `base` every tick says that nobody knows where it began.
- **Simulator:** the cloud's `list` says nothing about pushes, so a silent worker stays "unknown". `cloud-events.ts` → `settle` closes silent ones by hand. Take
  that out once silence closes them. `workerInTheCloud` starts a finished launch.
