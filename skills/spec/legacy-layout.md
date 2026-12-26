# Legacy Layout — Reference

Use this reference for an old [layout](references/layout.md) that lacks a ledger or still carries work inline. Check the board first. A confirmed board plan owns progress even if the files still look active. A frozen checklist or stub without its record is unavailable. Leave it intact and report the missing record.

## What a legacy spec looks like

- No `ledger/`, usually no `code-map.md`, no `phases/`, no `pr-opening.md`.
- `progress.md` holds **everything inline**: every phase block with its sub-checkboxes, plus accreted `## Implementation Notes`, session logs, and handoff blocks.
- `CLAUDE.md` frontmatter may be missing or partial; `status` may use the retired value `in-progress` (= `active`).
- A spec may be **mixed**: legacy `progress.md` plus a `ledger/` created later by `update` (see below). Look for unlinked or nested checkboxes even beside valid phase pointers. Adding a ledger leaves the plan where it was.

## When an old plan moves

With the board enabled and docs on main, the first project change starts upkeep in the background. Later changes can retry after an hour. Reading or previewing a plan leaves it alone.

- Upkeep joins whole open plans from the default branch. It preserves task IDs from revisions, ticks, evidence, deployment status, gates, dependencies and PR groups. Claims, live sessions, changes in worktrees or pushed branches, and unreadable copies defer the move.
- Unmatched boxes, conditions or missing phase files keep the entire plan in files. Report the file and the work that could not be carried across. Preserve inline work and use the fallbacks below to read it. Never tick around a refused join.
- A confirmed join freezes the list. Upkeep retries missing banners against the original source. A later tidy removes only verified plan content and leaves held files alone. The next human pack or list reports moves, pending banners and skips once.
- A deliberate `record export --unjoin` protects the restored plan before and after publication. Leave it in files until an explicit rejoin clears the marker.

## While the plan stays in files

- **The new rules still apply to new writes.** Nothing appends session logs, handoff blocks, or "Implementation Notes" to a legacy `progress.md`. New durable learnings go to a `ledger/` — created on request (below).
- **One notice, once per session:** `(legacy layout detected — reading progress.md as the phase source)`. Print it at first detection, never again.

## Per-mode fallbacks

### `status` (replaces status.md → *Read phases*)

Parse phase blocks inline from `progress.md`. For each block:

- **Goal** — text after `**Goal:**` if present; else the first descriptive prose line under the phase heading; else the phase title text after `Phase N — ` (for `## Phase 4 — Mechanism implementation`, Goal = `Mechanism implementation`). Empty only if all three are absent.
- **Implementation summary** — text after `**Implementation:**` / `**Approach:**`, or under an `## Implementation guidance` heading inside the block; else the first 3 sub-checkbox titles joined with `; ` truncated to ~100 chars (real spec content, not fabrication); else `N/A`.
- **Sub-checkbox counts** — `- [x]` / `- [ ]` lines directly inside the block.

Then continue at status.md → *Compute status per phase*. The rendered table is identical to the new layout's — only the parse differs. Render it even if every Delivers/Work cell is blank.

### `resume`

- **Stage A** works unchanged; *Render the status table* uses the `status` fallback above.
- **Stage B** replaces *Read scoped ledger and code-map* (the ledger filter) with reading `progress.md` in full — including `## Implementation Notes`, session blocks, and handoff blocks. Surface the most recent session/handoff content briefly so the user sees where things were left.
- Hand off to `execute.md` → *Load the principles* as normal.

### `execute`

*Load Stage B context* uses the `resume` fallback above.

### `update`

- Follow the plan-change rules in SKILL.md. Keep inline checklists intact when the board cannot represent them.
- **Never append a session log.** The old "Implementation Notes" section is left alone and never grown.
- **Offer `ledger/` creation** when durable learnings emerged: `This spec uses the legacy layout. Create a ledger/ folder to capture these learnings going forward? [y/N]`. On yes, scaffold `ledger/INDEX.md` and write the entries per update.md → *Capture learnings into the ledger*. Use the ledger for lessons and keep reading inline work here.
- **`code-map.md`** — likewise offer to scaffold if the session introduced load-bearing files. Don't force it.
- Everything else in update.md that targets `phases/`, `code-map.md`, or `pr-opening.md` is skipped when the file doesn't exist.

### `list`

- Missing or unparsable frontmatter → the spec is listed with `—` metadata cells and sorts last, counted in the `Legacy: N` clause.
- `in-progress` sorts with `active`.

### `create`, `prep`, `review`, `handoff`

Unaffected. `create` refuses to overwrite an existing `progress.md` regardless of layout. `review` writes to `reviews/` and `ledger/` — if `ledger/` is absent, offer to create it exactly as `update` does. `handoff` writes `in-flight/phase-<id>.md` and ledger entries; same offer.
