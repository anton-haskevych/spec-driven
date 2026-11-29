---
needs: [1]
pr: A
---

# Phase 2 — Close check and the close sentence

**Goal:** `spec.ts close-check` gives this tree's verdict, and every work report ends with the one close sentence built from it.

**Outcome:** Every session ends with "…all my work is on the remote. Yes, you can close." or the one thing still blocking, so Anton never has to ask · medium: one read-only command plus a line in each mode · risk: a false "safe" — the verdict reads git and GitHub after a fetch, never the agent's memory.

**Files to touch:**
- `skills/spec/tools/publish/close-check.ts` (new), `skills/spec/tools/commands/close-check.ts` (new), `skills/spec/tools/spec.ts`, `runtime/workflow-capabilities.ts` (`LOCAL_REPORTS`)
- `skills/spec/SKILL.md` (*Reports*, *Send to origin*), `handoff.md` §3–§4, `review.md`, `update.md` §9, `babysit.md` final report, `oversee-crew.md`/`crew-brief.md` (`Crew:` line)
- tests: `publish-close-check.test.ts` (new, pure), `tree-work.git.test.ts` (argv), `commands-table.test.ts`, `skill-wiring.test.ts`

## Implementation guidance

technical.md → *`spec.ts close-check`*; design.md → *The close sentence*. Compose, don't extract: `treeWork`, `mainAhead`, `prView`, `unsavedCodePaths` stay as they are. The pure verdict takes a facts object and returns the first blocker in technical.md's order; the command gathers facts with one fetch (5 s limit) and one `prView`.

A pushed branch with no PR is a blocker ("has 2 commits and no PR — opening it" when the mode may open one, else asks). Deleted spec docs count as not on main (ledger `gotcha-publish-docs-skips-deleted-files`). A lane uses its merged-back fact instead of a PR.

In handoff, `session end` moves after close-check, so a refused send is still on the board. Crew workers put the verdict into their `Crew:` line; no sentence for the overseer.

## Deliverables

- [ ] Pure `closeCheck(facts)` + line renderer: safe main, safe branch with PR, each blocker kind; tests
- [ ] Facts gatherer and `spec.ts close-check [--json]`; offline says so; `LOCAL_REPORTS`; command-table and argv tests
- [ ] SKILL.md *Reports*: the close sentence is the last line of every work report (three forms); wiring pin
- [ ] handoff §3–§4 (close-check after the send, `session end` after it), review, update §9, babysit final report end with the sentence; crew `Crew:` line carries the verdict; wiring pins

## Phase-local notes

Ledger `gotcha-pr-status-verdict-none-is-not-no-pr`: use `prView(<branch>)`, not `pr status`. `skill-wiring.test.ts` is over 250 lines: split it by topic in its own commit before adding pins.
