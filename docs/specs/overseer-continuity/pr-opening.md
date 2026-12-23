# PR opening for overseer continuity

## Spec state

Two PRs, each a release of its own.

- **A · phases 1 and 2.** Instructions are kept and reach the workers. Useful with today's manual handoffs.
- **B · phases 3, 5 and 4.** The rotation, first for Claude Code, then for Codex.

A named crew can also ship everything as one PR. No special start option is needed: nothing in this spec waits for its own release except the check in 5a.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] The version is raised for this release.
- [ ] B only: if `codex-hooks/hooks.json` changed, [the Codex trust step](../_ledger/gotcha-changed-codex-hooks-stop-the-codex-install.md) is reported to Anton separately.
