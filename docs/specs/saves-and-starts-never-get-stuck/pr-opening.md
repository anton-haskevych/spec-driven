# PR Opening — Saves and Starts Never Get Stuck

## Spec state

Eight code phases in four PRs, one release each. A: 1 and 2. B: 3. C: 4 and 5. D: 6, 7 and 8. A goes first. B and C can run side by side after A is merged. D comes last. B and C each pass alone and can still break main together, because C's table names what gets stuck today. Whoever merges second brings in main and runs that table once.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] PR C and D: `bun test ./skills/spec/tools/tests/interrupted-saves.git.test.ts` once
