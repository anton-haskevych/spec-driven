---
---

# Phase 3 — Prep, create and ideas send their docs

**Goal:** The modes that never committed or pushed — prep, create, ideas with the board off — commit and send their docs and end with the close sentence.

**Outcome:** A prepped brief, its research and a freshly written spec are on the remote the moment the session pauses or ends, never only in one checkout · small: prose in three mode files · risk: more commits on main from prep — spec docs only, which `push` already allows.

**Files to touch:**
- `skills/spec/prep.md` (2.3 brief stop, Stage 6), `skills/spec/create.md` (*After writing*), `skills/spec/idea.md:33`
- `skills/spec/tools/tests/skill-wiring.test.ts`

## Implementation guidance

design.md → *Prep and create*. Each step is "commit only `docs/specs/<name>/` (`git commit -- docs/specs/<name>/`, `[prep] <name>: …`, `[create] <name>`), then SKILL.md → *Send to origin*, then close-check's sentence". Never a bare `git commit`: the main checkout often holds another spec's docs or what Anton staged. Prep sends at the brief stop (so a session closed while Anton reads the brief loses nothing) and at the lock; it prints the sentence only where the session stops. Create sends, then prints the sentence before *Next sessions*.

idea.md today says "Don't commit unless the session is committing anyway" — replace it: a board-off idea file is committed and sent like any spec doc. Board on, a card is already on the record: nothing to do.

Coordinate with `fix/prep-create-one-session` (prep and create in one session, not on main as of 2026-11-28): with it, Stage 6 flows into create, so the lock sends but the sentence comes at create's end. Whichever lands second merges main and keeps both.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

From this repo's own prep (2026-11-28): sending from the main checkout in a `docs: branch` project is `spec.ts push` (spec-doc-only commits go straight to origin/main); it worked with unrelated uncommitted files present.
