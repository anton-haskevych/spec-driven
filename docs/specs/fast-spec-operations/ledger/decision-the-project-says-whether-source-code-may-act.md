---
kind: decision
applies-to: [general, load-bearing]
created: 2026-12-23T21:29:05-08:00
---

# The project says whether source code may act, not a variable

On December 23 a helper ran a command of this branch in a real clone, and the cleanup removed three folders. A hub of its own would not have stopped it: the cleanup reads the clone, and in an empty hub it sees no workers and its hourly turn is free. A sandbox run before the fix removed the folder with `SPEC_HUB` set to an empty folder too.

So `SPEC_HUB` only chooses the hub. Tools from a source checkout look at the remotes (`git remote -v`). One on a network makes it a real project, and there they push nothing, write nothing to GitHub, remove no folder and move no old files. When all are folders on this computer, as in the tests and rehearsals, everything works.

Source means that the package has a `.git` and isn't unpacked in a plugin cache. `.git` alone is wrong, because Codex's installed copy has one. A copy without `.git` counts as installed, so rehearse with a checkout.

Not covered: the main folder is still brought up to date, `launch` and `crew start` still open sessions, and a checkout cut before phase 12aa has no guard.
