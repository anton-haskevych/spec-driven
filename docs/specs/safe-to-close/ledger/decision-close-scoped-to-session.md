---
kind: decision
applies-to: [general, load-bearing]
created: 2026-11-28T19:50:35-08:00
---

# Close checks judge this session's spec and writes, never the whole tree

The main checkout is shared: prep, review, create and the overseer run there, Anton edits there, and another spec's
half-written docs are often in it. At review time, `docs/specs/goal-paths/` sat uncommitted in this repo's checkout.
Whole-tree facts would make a session push someone else's work, or end `Not yet` forever.

- `close-check <spec>` blocks on:
  - this spec's uncommitted docs (and an `--also` backlog file);
  - on a feature branch: uncommitted code and unpushed commits;
  - in the main checkout: local commits touching spec docs.

  Other specs' docs and main-checkout code are an `Also here:` line, never a blocker.
- The Stop hook checks only spec-doc paths this session wrote (a PostToolUse recorder), not git status of the tree.
- Commits always name the folder: `git commit -- docs/specs/<name>/`.
- Every fact must agree with the tool that clears it:
  - `pendingSpecDocs` (publish-docs' base), not a two-dot diff;
  - `laneTreeFacts`, not crew `laneFacts`;
  - no `mainAhead`.
- No PR in the middle of a PR group is **safe** (`Unopened:`). It blocks only when every code phase of the group is
  ticked; close-check never opens a PR.

Review 2026-11-28: raised by four of five personas (adversarial F1/F2, integration F1/F2, principal F2, prior-art F1/F7).
