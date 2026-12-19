# Gates

Named check lists the `/spec` loop runs. `settings.md` names which gate runs when; `pr-opening.md` files reference
them as `gate: <name>`.

## Optional feedback between edits

Run `bun test --changed=HEAD` for tests affected by local edits or `bun test --changed=origin/main` for the branch. Use `bun lint --changed=HEAD` for local diagnostics. Changed-file selection can miss dynamic imports and installed paths. Keep the regular gates below.

## per-commit

Runs after every green unit, before the commit. Seconds, no real git: the full suite belongs to `pre-pr` and CI.

- [ ] `bun check` and `bun lint` pass
- [ ] `bun run test:fast` passes with the test debt lock and Git tripwire armed (every test except `*.git.test.ts`)
- [ ] Changed `record/`, `claims/`, `core/land-*`, `publish/`, `trees/` or `mainline/`? Also run the `*.git.test.ts` files that cover them (`bun test <name>.git`)

## pre-pr

- [ ] `bun test` passes (every file, real git included)
- [ ] `bun check` is clean
- [ ] `bun lint` is clean

## Test cleanup

The fast command checks setup against `skills/spec/tools/tests/real-git/test-debt.lock.json` without invoking Git. After a successful full scan it rescans changed files and affected callers. CI compares the entire inventory and the proposed lock to the PR target or previous main commit before running the suite. Remove obsolete entries with their sites. Never raise a count to silence a failure. Check the caller, existing coverage and the cost of the new setup first.

During cleanup the agent regenerates the worklist with `bun scripts/test-debt-review.ts <worklist.md> <measurements.json>` from the repo root. Keep both files in the run's evidence folder outside the plugin. Measurements are a JSON array of objects with a repo-relative `path`, `source` and elapsed `ms`. Add `caller` only for an exact measured case and `failed` for a failing result. Group by source in priority order. Omit the measurements file for an unranked inventory.

Carry checked rows and notes forward by reusing the same worklist. Document retired behavior or surviving protection in the phase handoff. Editing the worklist cannot change the lock.
