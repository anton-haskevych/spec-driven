# Gates

Named check lists the `/spec` loop runs. `settings.md` names which gate runs when; `pr-opening.md` files reference
them as `gate: <name>`.

## Local development

`bun run verify` is the gate. When it passes, commit, push and move on.

Budget ten seconds of routine checks across a phase. Use Bun 1.5.0 and run `bun install` once in a new checkout.
During edits, test the behavior you changed with an exact unit test path. Reuse results on unchanged inputs.
Keep real Git replays, benchmarks, test debt scans and the full suite out of the routine commit, handoff and PR gates.
Don't add timings, repeated runs to look for flakes or comparisons with `main`. If a test you didn't touch fails, rerun
that test alone once, then check that one test on `main`. If it fails there too, report it and move on.

Real Git tests are slow, some take minutes each. Run only the ones the phase names. `bun test` refuses more than three
`*.git.test.ts` files at once. Don't split a wide sweep into several runs to get around it. `SPEC_GIT_SWEEP=1` allows
one, for a full audit or when Anton asks.

## bootstrap

- [ ] `bun --version` says 1.5.0. On a cloud machine with another version run `npm install -g bun@1.5.0`: `bun.sh` is blocked there.
- [ ] Run `bun install` once.

## per-commit

- [ ] Use `bun check --incremental` and `bun lint` with the focused test from the edit. Credit checks already run. On the last code change of the phase run `bun run verify` instead, once before handoff.

## pre-pr

- [ ] Reuse the phase's passing `bun run verify` for the same candidate. Run it once if missing or the code changed. This is the entire routine PR gate for this repo.

A spec's `pr-opening.md` may add a check that names an exact file or command and the risk it covers. Run it once per
candidate. Older specs ask for full, fast or wide Git suites. Those lines no longer apply: `bun run verify` replaces them.

`bun run verify` runs `bun check`, `bun lint`, `bun run unused` (Knip), the Codex startup check and focused `bun test`. It runs six test files at a time and should finish
within ten seconds. If it takes longer, say so and name the slowest file. It selects edited unit tests, otherwise
direct unit test callers of changed files, otherwise the playbook and settings smoke tests. A few files add the tests that
broke unseen after them (`ALSO` in `scripts/phase-tests.ts`). It includes
uncommitted and untracked changes. Every selection also runs runtime and module boundaries, the way out of each command, configured lint examples,
host decisions, the list of real Git tests, contributor checks, both project hook replays and the selector test, even for configuration-only edits.
Package imports, workflow and crew guides, both revision entries, overlapping edits, delayed handoff and cloud batch reads also run on every selection.
The crew simulator (`tests/simulator/`) always runs with them, within 3 seconds and with
the same orders every time. CI also tries new ones. A failure there prints its seed: rerun it with `SIM_SEED=<seed>`, and
keep the shortest steps as a named case. For a different starting commit set `VERIFY_BASE` to that commit.
For a caller reached only through a subprocess or fixture, choose the relevant small test during implementation.
Report what ran accurately. A focused pass does not certify a full suite.

## Test cleanup

For an explicit audit only, `bun run test:fast` runs the Git-free suite with its tripwire and test debt scan.
The manual full workflow compares the inventory and proposed lock to the previous commit and runs `SPEC_GIT_SWEEP=1 bun test`.
Remove obsolete entries with their sites. Never raise a count to silence a failure.

During cleanup the agent regenerates the worklist with `bun scripts/test-debt-review.ts <worklist.md> <measurements.json>` from the repo root. Keep both files in the run's evidence folder outside the plugin. Measurements are a JSON array of objects with a repo-relative `path`, `source` and elapsed `ms`. Add `caller` only for an exact measured case and `failed` for a failing result. Group by source in priority order. Omit the measurements file for an unranked inventory.

Carry checked rows and notes forward by reusing the same worklist. Document retired behavior or surviving protection in the phase handoff. Editing the worklist cannot change the lock.
