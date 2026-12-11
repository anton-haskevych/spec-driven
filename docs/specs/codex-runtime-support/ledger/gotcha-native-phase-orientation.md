---
kind: gotcha
applies-to: [phase 4, phase 4d, phase 2f]
created: 2026-12-11T14:13:42-08:00
---

# Keep the requested operation separate from the context pack

A local update or handoff loads the resume pack. Stored claim checks also use resume internally. Authorizing commands by that pack alone loses the difference between reading status, waiting for confirmation and updating tasks. The first ready phase can also differ from the requested phase.

Carry the initiating mode, target and confirmation through both guards. Use the explicit target even when it is complete or waiting. The phase 4 entry records a separate resume confirmation with `--confirmed`. Only the conversation can establish what the user approved. Keep Stage A cheap and stop before Stage B.

Check context, full doctor and per-file doctor together. A read-only joined plan used to suggest a shared repair from all three surfaces. See pilot-policy, pilot-context and record-readers.git in skills/spec/tools/tests.
