---
needs: [1, 2]
same-files-as: [2]
pr: A
---

# Phase 3 — Prep, create and ideas send their docs

**Goal:** The modes that never committed or pushed — prep, create, ideas with the board off — commit and send their docs and end with the close sentence.

**Outcome:** A prepped brief, its research and a freshly written spec are on the remote the moment the session pauses or ends, never only in one checkout · small: prose in three mode files · risk: more commits on main from prep — spec docs only, which `push` already allows.

**Files to touch:**
- `skills/spec/prep.md` (2.3 brief stop, Stage 6), `skills/spec/create.md` (*After writing*), `skills/spec/idea.md:33`
- `skills/spec/tools/tests/skill-wiring.test.ts`

## Implementation guidance

design.md → *Prep and create*. Each step is "commit `docs/specs/<name>/` (`[prep] <name>: …`, `[create] <name>`), then SKILL.md → *Send to origin*, then the close sentence". Prep sends at the brief stop (so a session closed while Anton reads the brief loses nothing) and at the lock. Create sends before *Next sessions*.

idea.md today says "Don't commit unless the session is committing anyway" — replace it: a board-off idea file is committed and sent like any spec doc. Board on, a card is already on the record: nothing to do.

Coordinate with `fix/prep-create-one-session` (prep and create in one session): whichever lands second merges main and keeps both.

## Deliverables

- [ ] prep.md: commit + send at the brief stop and at the lock; close sentence at both; wiring pin
- [ ] create.md *After writing*: commit + send before *Next sessions*; close sentence; wiring pin
- [ ] idea.md: board-off idea file committed and sent; wiring pin

## Phase-local notes

From this repo's own prep (2026-11-28): sending from the main checkout in a `docs: branch` project is `spec.ts push` (spec-doc-only commits go straight to origin/main); it worked with unrelated uncommitted files present.
