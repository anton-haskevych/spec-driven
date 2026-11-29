# PR Opening — Safe to Close

## Spec state

6 code phases. Suggested split: PR A = phases 1–5 (safe to close: send and resolve-docs, close-check, every mode sends,
reconcile, Stop hook); PR B = phase 6 (context budget hook + `core/session-state.ts`), independent, can land first.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Release: version = main's minor + 1 at merge time (`python3 scripts/version.py --set <v>`), `python3 scripts/version.py` reports every version in sync, ROADMAP row, README rows for the new commands and hooks
- [ ] Changed mode files read end to end once: no "don't retry, force or work around it", "the next session merges main" or "You cannot measure your own token usage" left (`rg` for each)
- [ ] PR A: a live probe in a scratch repo — a session that edits a spec doc and stops gets the Stop hook's message once, a clean one gets nothing, and a session that only reads while another spec's docs sit dirty in the tree gets nothing
- [ ] PR A: a live resolve-docs round in a scratch repo with a real docs conflict lands on main with origin as first parent and leaves no tree under `spec-board/resolve-docs/`
- [ ] PR B: a live probe past 500K tokens (or a transcript fixture at that size) shows the warning once
