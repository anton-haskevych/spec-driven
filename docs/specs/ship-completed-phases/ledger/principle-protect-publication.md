---
kind: principle
applies-to: [phase 2+]
created: 2026-12-20T17:00:57-08:00
---

# Recheck the release at the writer

Every push onto the integration branch saves its range in `specBranch.pushes`: a lane's through `merge-back`, the sitter's through `push`. Closing a worker has no part in it. Until the remote has it, the release waits (`decision-fit-the-hub.md`).

Every push asks `pushGate` (`plan/push-gate.ts`), which `pushBranch`, `pushCommit`, `pushLane`, `openSave` and `stage` require. A new way to push takes it too.

Task ticks push the current branch, and `merge-back` pushes through `leasePush`, so a check in `pushBranch` alone misses it. A tick made offline pushes later through `publish/push-commit.ts`. Ordinary claims can save HEAD. The opener can also push before creating the PR. Exercise both ordinary hosts against the same disposable origin. Verify the remote branch, claims, reservations and observed PR after a refusal or lost response.
