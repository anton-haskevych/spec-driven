# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

## Gotchas
- `docs/specs/_ledger/gotcha-merge-commit-hides-files-from-log-name-only.md` — [general] — git log --name-only hides a merge's files: diff against the tip

## Principles

## Domain

## Decisions
- `decision-context-nudge-returns.md` — [phase 6] — Anton reversed decision-no-context-nudge: warn 500K, insist 700K
- `decision-close-is-one-sentence.md` — [general, load-bearing] — the close is one sentence from close-check, never a checklist
- `decision-close-scoped-to-session.md` — [general, load-bearing] — close checks judge this spec and this session's writes, not the tree
- `decision-docs-conflict-resolved-on-main.md` — [phase 1+] — resolve-docs lands a docs conflict on main; never merge main into the branch
- `decision-resolve-docs-tree-under-trees-root.md` — [phase 1+] — .git refuses edits: tree under the trees root, state in its git dir

## Workarounds
