# PR opening for overseer continuity

## Spec state

One PR for all phases, from `feat/overseer-continuity`, released as 2.108.0. The overseer decided this: nothing in this spec waits for its own release except the watching in 5a, which happens after it.

PR #151 (cloud-workers C, 2.107.0) merged first, with hub schema 17. This one has 20, so no number changed.

## Pre-PR checks

- [x] gate: pre-pr
- [x] The version is 2.108.0 in all three declarations.
- [x] `codex-hooks/hooks.json` did not change. If it does after all, [the Codex trust step](../_ledger/gotcha-changed-codex-hooks-stop-the-codex-install.md) is reported to Anton separately.
- [x] Once PR #151 is on main: main is merged in, `SCHEMA` is still 20 and `runs.cloud_workers` is in the table. A copy of a real hub at 17 came to 20 with every row kept. The hubs at 20 without that column were 36 empty ones of test runs, all in the temp folder.
