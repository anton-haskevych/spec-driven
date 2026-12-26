# Status Mode

## Overview

Report the requested spec and phase from the requested source. Return a supplied table and summary exactly. For published status require a named spec and include the origin branch, commit, ownership and warnings. Leave pending changes untouched.

For a local request retain all cache and pending warnings. Report a missing or unavailable result or refusal and stop. Never fetch, retry live or reconstruct a local result from frozen files. End after the report without suggestions or questions.

## Source

Use the checkout result for `--local` and the verified published read for `--published`. Both end here. A `Status unavailable` line ends any status request on either host.

## 1. Resolve feature name

- If `$ARGUMENTS` (after stripping the `status` token) contains a feature name, use it.
- Else infer from conversation context (same rule as SKILL.md's empty-args branch). Propose a kebab-case slug and confirm with the user only if ambiguous.
- Run SKILL.md → *Preconditions*. A prep-stage spec prints the `status` message from its table and stops.

**If a `<spec-pack>` for this spec is present**, its status table was already rendered to the rules below. Print that table and summary line exactly as given, and stop. Skip the tool references.

If you need to identify a partial result, see [context pack contents](references/tools/sessions.md#context-pack-at-load).

## 2. Legacy layout

If *Preconditions* flagged a legacy layout, read `legacy-layout.md` → `status` for the inline parse, then continue at §4. Otherwise proceed to §3.

## 3. Read phases

Read `progress.md`. A spec on the board keeps only a stub there (it starts `> On the board since`): read its `spec.json` and phase documents instead ([Reading a joined spec without Bun](references/plan-changes.md)); use current tasks, deployment marks and PR evidence, skipping retired phases. Never infer release from a frozen file or a merged PR. Otherwise parse its `## Phases` section into a list of records:

`{ number, name, top_level_checked, pointer }`

For each phase, read the file at `pointer` (flat file or folder's `plan.md`). Read all phase files in parallel. Take `work` from the board phase or file frontmatter. Read `setup` as “set up”. For an absent or unfamiliar kind, use “code” unless `code: false` means “no code”.

From each phase file, extract:

- **Delivers** — the first sentence of the line starting with `**Outcome:**` (plain words: what changes for the user). No Outcome line → the line starting with `**Goal:**`. Neither → the phase title text after `Phase N — `; if that's also blank, leave the cell empty.
- **Implementation summary** — the prose under `## Implementation guidance`. Take the first sentence (split on `. ` followed by a capital), strip trailing punctuation, and truncate to ~100 chars with `…`. Used for the Work column. If the section is missing or empty, **fall back to the first 3 sub-checkbox titles under `## Deliverables` joined with `; ` and truncated to ~100 chars** (sub-checkbox titles are real spec content, not fabrication). If there are no sub-checkboxes either, emit `N/A`.
- **Sub-checkbox counts** — under `## Deliverables`, count `- [x]` (`done_subs`) and `- [ ]` (`open_subs`). `total_subs = done_subs + open_subs`. If no `## Deliverables` section exists, count all `- [x]`/`- [ ]` lines in the file.

## 4. Compute status per phase

Scan in plan order. For a file plan, the top-level tick establishes completion. A joined phase requires at least one task, all tasks done and none awaiting publication. New open work takes precedence over an old release mark.

| Condition | Status |
|---|---|
| Completed code with a deployment mark | `✅ live` |
| Completed non-code work or any other ticked file phase | `✅ done` |
| Joined code complete with merge evidence covering the work | `🟣 merged · awaiting release` |
| Joined code complete without merge evidence | `🔵 built · awaiting merge` |
| Open with checked tasks | `🟡 WIP (done_subs/total_subs)` |
| Open with no checked tasks, first to claim active or WIP | `🟢 active` |
| Open with no checked tasks after an active or WIP row | `⬜ pending` |

Use the supplied reason after `🟣 merged ·` when known, including manual release, gate or failed workflow details. A PR must cover the phase’s current work. Never grant merge credit for work added later. A release wait consumes no active slot.

## 5. Render

**The output format is a markdown table. This is mandatory.** Never render the data as cards, vertical "key: value" blocks, separator-divided sections (`────────`), or any other shape. The user expects a table; produce a table.

Output:

```
# <Feature Name> — Status

| Phase | Status | Delivers | Work |
|-------|--------|----------|------|
| 1 — Canonical schema | ✅ live | Single source-of-truth schema for invoices | Define Zod schema in `lib/schema.ts`; wire into existing pipeline |
| 2 — Migration runner | 🟡 WIP (3/5) | Idempotent runner that backfills legacy rows | CLI under `scripts/migrate/`; chunked batches via existing pg client |
| 3 — CSV import | 🟢 active | CSV ingestion path that reads Momence exports | N/A |
| 4 — Reporting | ⬜ pending | Aggregated weekly revenue by studio | Reuse `analytics/aggregate.ts`; new SQL view per studio |
| 5 — Dashboard · design | ⬜ pending | Studio-level KPI view | N/A |

<Feature Name> · left: code 3, design 1
```

### Required output rules

- The header row is exactly: `| Phase | Status | Delivers | Work |`. Do not rename, reorder, add, or drop columns.
- One table row per current phase in plan order. Append the kind to each non-code Phase cell, as in `9 — Contacts export · ask`.
- Use the status forms from section 4. Append ` · due YYYY-MM-DD` to an open phase with a due date.
- Truncate the Delivers cell to ~80 characters with `…` if longer.
- Truncate the Work cell to ~100 characters with `…` if longer.
- If Work cannot be derived, render literally `N/A` (not blank, not `—`).
- Pipes inside any cell must be escaped (`\|`).
- After the table print one line beginning with the spec name. Separate its parts with ` · `. Use `built and live` only if there is code and all of it is live. Count open phases once per kind in the order `code, design, set up, check, ask, no code`. Omit zero counts and the entire `left:` part when empty. Append `awaiting merge N` and `awaiting release N` for built and merged phases separately. If no part remains, use `done`. Never infer a pending switch from release alone.

```
studio-media · built and live · left: set up 2, ask 1
gift-cards · left: code 3, design 1, set up 1
checkout · left: check 1 · awaiting release 2
```

### Forbidden output patterns

Any of these is a bug — do not produce them:

- Card-style or vertical "Phase: …, Status: …, Pointer: …" rendering of phase data.
- Separator lines (`────────`, `===`, `---` outside the markdown header) between phases.
- Internal diagnostic fields exposed in the user output: `Top-level checkbox:`, `Pointer:`, `Sub-checkbox count:`, `Layout:`, `Inline: yes`, etc. Those are reasoning artifacts; they never reach the user.
- Status values outside section 4 and the missing-file exception (plus the due suffix) — no `not started`, no `queued`, no `done ✅` (with the check trailing), no `🚧`, no `📝`.
- Renaming columns: `Description` instead of `Delivers`, `Implementation` instead of `Work`, etc.
- Adding extra columns.
- Dropping the table format because a parse came up short — render the table even if every Delivers cell and every Work cell is blank or `N/A`.
- Adding prompts, follow-up questions, or ledger context after the summary line in `status` mode. (Resume mode adds a "Suggested next chunk" block after the table — that is allowed in resume, never in status.)

## 6. Edge cases

- **No phases planned** (empty `## Phases` section) — print the table header followed by a single row: `| — | — | No phases planned yet. | — |` and stop.
- **Phase pointer points at a missing file** — render the row with status cell `⬜ MISSING`, Delivers `<pointer> not found.`, Work `N/A`.
- **Multiple phases share a number** — render both; suffix the second with `(duplicate)`.
- **Goal line absent** — leave Delivers blank rather than fabricating.
- **Implementation guidance section absent** — render Work as `N/A`. Never synthesize implementation prose from the goal or deliverables.
