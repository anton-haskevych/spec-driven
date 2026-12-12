# In-flight state

**Session ended** 2026-12-11
**Active phase** 4b — Verify independent review

## Where things stand

Fixture tests cover reviewer reservation, persona selection, preservation of review history and scoped commit evidence. The packaged entry has neither planning nor review enabled. See the [2.75.0 checks](../research/phase-6/2026-12-11-release-2.75.0.md).

## Pick up from here

Complete 4a first. On a single installed build verify a fresh reviewer, council, all five reviewers, project overrides, missing results and decisions. Retain an immutable review and run the full cycle through confirmed resume.

Local review validation now checks the committed snapshot date, slug, specialist names and nonempty body. It checks earlier reviews in the index and worktree, and rejects task, outcome and research changes in the review commit. Native reviewer participation and the actual synthesis still need independent evidence.
