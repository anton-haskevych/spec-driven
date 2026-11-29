# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

## Gotchas
- `docs/specs/_ledger/gotcha-merge-commit-hides-files-from-log-name-only.md` — [general] — git log --name-only hides a merge's files: diff against the tip
- `docs/specs/_ledger/gotcha-transcript-usage-repeats-per-content-block.md` — [general] — transcript usage repeats per content-block line: take the last, never sum
- `docs/specs/_ledger/gotcha-git-name-only-quotes-non-ascii-paths.md` — [general] — Read git path lists with `-z`: without it git quotes non-ASCII paths
- `docs/specs/_ledger/gotcha-find-project-dir-is-not-the-git-root.md` — [general] — findProjectDir isn't git's root: give git paths relative to gitRoot
- `docs/specs/_ledger/gotcha-frozen-fixture-imports-change-only-relocated.md` — [general] — Frozen fixture import moved: change only relocated in its manifest

## Principles
- `docs/specs/_ledger/principle-fault-inject-a-gatherer-that-can-say-safe.md` — [general] — fault-inject a gatherer whose facts can end in safe

## Domain

## Decisions
- `decision-context-nudge-returns.md` — [phase 6] — Anton reversed decision-no-context-nudge: warn 500K, insist 700K
- `decision-context-budget-advises-never-blocks.md` — [phase 6] — the hook only adds context; a hard block past ~850K is Anton's call
- `decision-close-is-one-sentence.md` — [general, load-bearing] — the close is one sentence from close-check, never a checklist
- `decision-close-scoped-to-session.md` — [general, load-bearing] — close checks judge this spec and this session's writes, not the tree
- `decision-docs-conflict-resolved-on-main.md` — [phase 1+] — resolve-docs lands a docs conflict on main; never merge main into the branch
- `decision-resolve-docs-tree-under-trees-root.md` — [phase 1+] — .git refuses edits: tree under the trees root, state in its git dir
- `decision-merged-pr-head-counts-as-on-remote.md` — [phase 2+] — a merged PR's head is an excluded ref, not a rule that skips facts

## Workarounds
