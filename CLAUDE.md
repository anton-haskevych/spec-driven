# Spec-driven development

Use `bun check` exclusively for type checking this repository. Run it from the repository root with Bun 1.5.0, the version used in CI. Run `bun install` once in each new worktree first.

Use `bun test`, `bun check` and `bun lint` in local checks, agent instructions and CI. Leave the `test`, `check` and `lint` script names free so Bun invokes its built-in tools.

## Verification: `bun run verify`, then ship

- **While editing:** run the one unit test file for the behavior you changed.
- **Before handoff or a PR:** run `bun run verify` once. It checks types, lint and the tests tied to your changes, and aims for under ten seconds.
- **When it passes, you are done.** Commit, push and move on. Rerun it only if the code changed.
- **Skip everything else** unless Anton or the phase asks for it by name: the full suite, `test:fast`, real Git sweeps, repeated runs to look for flakes, timings, benchmarks and comparisons with `main`.
- **A test fails that you didn't cause:** rerun that one test alone, once. If it still fails, check that one test on `main`. If it fails there too, say so and move on.
- **A real Git test is named by the phase:** run that file, three files at most.

Follow [the project gates](docs/specs/_playbook/gates.md) for details. When this plugin runs in another project, follow that project's checks.

## Engineering judgment and workflow reliability

### Start with the intended outcome

Understand what Anton wants to accomplish and how he actually uses the plugin. Investigate the existing workflow before designing changes. Explain decisions in plain English using concrete examples.

### Challenge every safeguard

Before introducing a verification, restriction, approval or prerequisite, answer these questions.

- What concrete failure does this prevent?
- Has it actually happened, or is it hypothetical?
- What already protects against it?
- What happens when the safeguard itself fails?

Prefer removing unnecessary complexity. A hypothetical edge case alone is insufficient justification for making the normal workflow harder.

### Design for recovery

Every reservation, lock and ownership restriction needs a reliable recovery path. A failed operation must leave the system usable. Recovery should happen automatically through the existing workflow wherever possible.

Preserve actual work, prevent conflicting writers and protect consequential operations. Keep ordinary local reads independent of external services.

### Preserve autonomy

The overseer owns routine decisions, coordination, recovery and continuation. Avoid introducing manual commands, additional approval turns or operational chores for Anton.

### Verify the real outcome

Reproduce the original failure. Test the proposed fix through the actual caller. Verify existing stranded work can recover, competing work remains protected and retries cannot cause duplicates.

This applies to bug fixes and uses the smallest run that shows the result. It adds no wider test run.

After an authorized release, verify installation and observe the original workflow succeeding in practice. A passing test suite alone does not establish successful recovery.

### Keep changes incremental

Prefer a focused correction over a new architecture or broad redesign. Investigate adjacent problems caused by the same underlying design mistake. Use real experience to guide subsequent improvements.
