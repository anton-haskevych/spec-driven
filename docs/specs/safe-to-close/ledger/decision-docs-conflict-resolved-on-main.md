---
kind: decision
applies-to: [phase 1+]
created: 2026-11-28T19:50:35-08:00
---

# A docs conflict is resolved onto main in a throwaway tree, never by merging main into the branch

`diverged on main` (publish-docs) and `origin changed the same lines` (sync-main) are always spec-doc conflicts. The
publish snapshot holds only spec docs (`snapshot.ts:45-55`), and sync-main refuses code on main.

So `spec.ts resolve-docs`:
- cuts a per-session tree at the fetched origin tip (`<git-common-dir>/spec-board/resolve-docs/<session>`);
- merges in the docs side: the snapshot on a feature branch, local main's spec-doc commits in the main checkout;
- lets the session resolve;
- refuses on `--push` anything outside spec docs, markers or MERGE_HEAD;
- lease-pushes to main, removes the tree, and lets the branch catch up (snapshot merged back; sync-main fast-forward).

Rejected (first draft): `git merge origin/<default>` into the feature branch. It brought main's code in at handoff, ran
no `gates.after-merge-main`, could conflict in code files, put local main first-parent, used one shared worktree path,
and went against "main reaches the spec branch through lanes". Review 2026-11-28: principal-engineer F1,
adversarial-tester F3–F5/F11, integration-architect F4/F5, code-quality F2/F3, prior-art F5.

Catch-up (council 2026-11-28, Linus): on a feature branch, after the snapshot is merged back, the branch also takes
main's resolved copy of the snapshot's files as a docs-only commit (`commitOnto`, then `--ff-only`). Without it the
branch kept its pre-resolution copy and re-conflicted on its next publish and at PR merge. Still no code from main.
