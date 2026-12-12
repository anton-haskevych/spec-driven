# Ledger Index (layout v1)

## Gotchas

- `gotcha-completed-handoff-recovery.md` — [phase 2f, phase 6] — verify the published chain before archiving completed transfers

- `gotcha-session-host-collisions.md` — [phase 2c, phase 2d, phase 2e, phase 2f, phase 3b] — scope session equality to its machine and match the remote holder

- `gotcha-codex-plugin-hook-review.md` — [phase 4c, phase 4d, phase 6] — bundle changes can trigger review even with unchanged commands

- `gotcha-native-phase-orientation.md` — [phase 4, phase 4d, phase 2f] — a pack cannot grant another operation or select another phase

- `gotcha-pilot-worktree-filter.md` — [phase 2a, phase 2d, phase 4d] — filtered worktree lists can hide linked checkouts

- `gotcha-recon-fork-metadata.md` — [phase 2a, phase 2c, phase 4d] — recon children can also carry copied history

- `gotcha-pilot-cwd-aliases.md` — [phase 2, phase 2a, phase 2c, phase 2d, phase 4d] — resolve competitor cwd before judging occupation

- `gotcha-native-install-evicts-previous-cache.md` — [phase 1, phase 2, phase 4, phase 6] — native old paths can disappear; use fresh-session recovery
- `gotcha-native-interrupt-needs-terminal-cleanup.md` — [phase 1, phase 3b, phase 6] — interrupt acknowledgement does not prove descendant cleanup
- `gotcha-bun-docs-exceed-installed-api.md` — [general] — verify installed Bun APIs and bound socket cleanup
- `gotcha-codex-session-launch-needs-worktree-and-boot.md` — [general] — verify native cwd and actual candidate boot context
- `gotcha-old-readers-ignore-runtime-claims.md` — [phase 2+] — ordinary resume can load an older Claude plugin that cannot protect Codex claims

## Principles

- `principle-claim-projection-is-not-a-write-model.md` — [phase 2, phase 2b, phase 2d, phase 2e, phase 3b, phase 6] — preserve raw documents separately from policy projections
- `principle-unknown-never-means-free.md` — [general] — unknown evidence cannot release work

## Decisions

- `decision-compatible-writers.md` — [phase 2d, phase 2e, phase 2f, phase 3b, phase 3c, phase 6] — require compatible installs and one restart of older spec sessions

- `decision-deliver-value-incrementally.md` — [general, load-bearing] — existing specs first, verified improvements across sessions
- `decision-native-host-updates-only.md` — [general] — native hosts own updates; Phase 5 stays withdrawn
- `decision-use-native-updates.md` — [phase 1, phase 2, phase 4, phase 6] — native updates with fresh-session recovery; no custom retention
- `decision-plugin-updates-preserve-session-versions.md` — [phase 1, phase 4, phase 5, phase 6] — superseded release requirement; retain historical evidence
- `decision-runtime-boundaries.md` — [general] — one shared workflow, adapters at native boundaries
- `decision-source-based-immutable-releases.md` — [general] — source-contained native assets; existing release mechanisms only
