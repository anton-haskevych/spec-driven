---
kind: gotcha
applies-to: [general, load-bearing]
created: 2026-12-23T19:44:30-08:00
---

# A session that gives its phase back is noted before origin deletes the claim

`phase_folders` tells a session that lost its phase from one that gave it back. The row was written after the claim's ref was gone. A process that died in between left a session that read "no longer has phase 2, and nobody has it now", so its next command refused to push and `finish` skipped the send.

`commands/release-claim.ts` writes it first now, and takes it back when origin refuses. The events can't tell the two apart: `claim-released` carries the session of the claim, whoever deleted it. `finish.git.test.ts` kills the installed command with every push it makes, and found this.
