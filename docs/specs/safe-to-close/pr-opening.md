# PR Opening — Safe to Close

## Spec state

6 code phases. Suggested split: PR A = phases 1–5 (safe to close: send and resolve-docs, close-check, every mode sends,
reconcile, Stop hook); PR B = phase 6 (context budget hook + `core/session-state.ts`), independent, can land first.

## Pre-PR checks

- [x] gate: pre-pr — 2026-11-28 at 8f227aa: `bun test` 2608 pass / 0 fail (real git included), `bun run typecheck` clean
- [x] Release: version = main's minor + 1 at merge time (`python3 scripts/version.py --set <v>`), `python3 scripts/version.py` reports every version in sync, ROADMAP row, README rows for the new commands and hooks — 2.69.0 (main 2.68.0), `version.py` all in sync, ROADMAP *Safe to close (2.69)* row, README bullets *Close sentence*, *Docs conflicts resolved*, *Context budget* (cd70d46)
- [x] Changed mode files read end to end once: no "don't retry, force or work around it", "the next session merges main" or "You cannot measure your own token usage" left (`rg` for each) — 2026-11-28: `rg -F` over skills/, hooks/, README: all three only in the guard `tests/skill-send-wiring.test.ts`
- [x] PR A: a live probe in a scratch repo — a session that edits a spec doc and stops gets the Stop hook's message once, a clean one gets nothing, and a session that only reads while another spec's docs sit dirty in the tree gets nothing — 2026-11-28, scratch repo, three `claude -p --plugin-dir <branch>` sessions: edit of foo/design.md → one `spec-driven unsaved:` message naming only that file; clean session and read-only session (other spec's design.md dirty) → none
- [x] PR A: a live resolve-docs round in a scratch repo with a real docs conflict lands on main with origin as first parent and leaves no `.resolve-docs-*` tree under the trees root and no round state in the git dir — 2026-11-28, scratch origin + clone: publish-docs refused naming resolve-docs; one round resolved, `--push` → `Resolved: docs on main (bcb565f) · feat/foo caught up`; main's first parent = origin's old tip 58bdbc3, branch code not on main, no `.resolve-docs-*` tree, worktree, temp branch or state left
- [x] PR B: a live probe past 500K tokens (or a transcript fixture at that size) shows the warning once — 2026-11-28, 3 MB transcript fixture ending in 3 usage lines of 512K: hook run 3× in one session → warning once (~512K, not summed), then silent
