---
kind: decision
applies-to: [phase 1+]
created: 2026-11-28T20:02:29-08:00
---

# resolve-docs' throwaway tree lives under the trees root, its state in the tree's own git dir

The plan put the tree at `<git-common-dir>/spec-board/resolve-docs/<session>`. The probe (2026-11-28) failed: the
file guard refuses an Edit or Write there ("Write targets the main repo"), and the bash guard refuses `git worktree add`
under `.git`. The session must edit the conflicted files, so the tree goes to `<trees root>/.resolve-docs-<session>` on
branch `spec-driven/resolve-docs-<session>`.

- The branch prefix is the one mark: `loadWorkspaces` drops those worktrees, so scan, prune, placement and the board
  never see them.
- Round state (`tip`, docs sha, `round`, paths) is a file in the tree's own git dir: `git worktree remove` deletes it
  with the tree, so the two never drift (council 2026-11-28, Feathers).
- A start with this session's tree already there reprints where it stands; it never wipes a resolution or resets the
  round. Other sessions' trees older than 24 h are removed at start.
