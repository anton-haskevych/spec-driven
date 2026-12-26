# Write an approved plan

Follow [create §6](../create.md#6-write). For a board plan read [With the board on](#with-the-board-on) before writing progress or phase files. Preserve prep work. When the files and any board plan are ready, return to [After writing](../create.md#after-writing).

#### `docs/specs/$ARGUMENTS/CLAUDE.md`

Fill the relation fields from prep's overlap findings (see `prep.md` → *Overlap check*). Without prep, run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts graph files <the files this spec will touch>` first. Declare only relations this spec owns ([Relations between specs](layout.md#relations-between-specs)), and drop any field that stays empty. A spec this one needs that doesn't exist yet is spun off, one seed and one launch each (prep.md → *Spin-off*), never hand-written as a stub brief here; then `needs: [<it>]` on the phases that wait.

```markdown
---
created: <ISO 8601 with timezone, e.g. 2026-04-14T10:30:00+02:00>
updated: <ISO 8601 with timezone>
status: <draft, or the closest value the project allows (SKILL.md → Stage vs. status)>
area: [<from taxonomy>]
domain: [<from taxonomy>]
scope: [<from taxonomy>]
priority: <p0 | p1 | p2 | p3, only if the user set one; board on and prep gave the spec a card: set it there, below>
due: <YYYY-MM-DD, only if there is a real date; same rule as priority>
part-of: <parent spec, only if one exists>
needs: [<spec or spec#phase that must land first>]
supersedes: [<spec#phases this spec replaces>]
related:
  - <spec>: <one-line why>
---

# [Feature Name] Spec

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent from prep (present when prep ran) |
| `design.md` | Product & UX spec — wireframes, copy, decisions |
| `technical.md` | API contracts, architecture, data models |
| `progress.md` | Thin index of phases (checkboxes + pointers) |
| `pr-opening.md` | PR-readiness gate — spec state + pre-PR checks (not a phase) |
| `code-map.md` | Load-bearing files inventory |
| `phases/` | Per-phase detail — one entry per phase, flat file or folder |
| `ledger/INDEX.md` | Forward-propagating learnings — scan here first |
| `in-flight/` | Ephemeral pending state, one file per phase (on-demand) |
| `reviews/` | Collegium review snapshots (on-demand) |
| `research/` | Deep research output snapshots (on-demand) |

## Relationship to code

This spec is a *design document*, not a live mirror. For ground-truth architecture, see:
- [relevant CLAUDE.md files and feature docs in this project]
```

**Priority and due date with the board on.** A spec's priority and due date are read from the cards that cover it. When prep gave the spec a card (`spec.ts card list` shows one `covered by <name>`), set them with `spec.ts card update <id> --priority … --due …` and leave them out of `CLAUDE.md`. With no card yet, write them here: `plan apply` makes the spec's card from this file.

#### `docs/specs/$ARGUMENTS/design.md`

Product & UX spec containing:
- Purpose and problem statement
- Key decisions table (from *Decide*)
- Target audience
- Core flow / interaction model
- Screen states with ASCII wireframes or system diagrams (from *Design*)
- Copy for each state (if user-facing)
- Edge cases
- UX rationale where relevant

#### `docs/specs/$ARGUMENTS/technical.md`

Technical spec containing:
- API contracts (endpoints, request/response shapes)
- Data models / schema changes
- Architecture (file tree, routing, state management — whatever applies)
- Constants (copy, config values, enums)
- Integration points with existing systems

#### `docs/specs/$ARGUMENTS/progress.md`

**Thin index only.** Short, scannable, pointer-driven.

```markdown
# [Feature Name] — Progress

> This file is a thin index. Phase details live in `phases/phase-<N>-<slug>.md` (flat)
> or `phases/phase-<N>-<slug>/plan.md` (folder). Forward-propagating learnings live
> in `ledger/`. Ephemeral state lives in `in-flight/phase-<N>.md`. Pre-PR checks and PR-readiness
> live in `pr-opening.md`. Never write session logs, handoff blocks, or verification
> steps here.

## Success metrics

- [what we'll measure]

## Phases

- [ ] Phase 1 — <Name> → `phases/phase-1-<slug>.md`
- [ ] Phase 2 — <Name> → `phases/phase-2-<slug>.md`
- [ ] Phase 3 — <Name> → `phases/phase-3-<slug>/plan.md`
- ...
```

**Do NOT add** Implementation Notes sections, TODO Later sections, Decisions tables, sub-checkboxes, or session logs to this file. Those live elsewhere per the [layout](layout.md#progressmd-rules).

#### `docs/specs/$ARGUMENTS/pr-opening.md`

The PR-readiness gate — **not a phase**. Two sections only; keep the whole file tight. Skip this file when every phase is a task phase: nothing opens a PR.

```markdown
# PR Opening — [Feature Name]

## Spec state

> Under 20 lines. The suggested PR split, then one `PR #<n> · <branch>` line per PR,
> added once when it opens, and merge records. Phases done / left are not written
> here: progress.md, status and the board show them.

<N> code-only phases planned. Suggested PR split: <from `spec.ts ready <name>`>.

## Pre-PR checks

Scoped to the subprojects this spec touches (derive from `code-map.md`). Tick each
before opening the PR — never straight to `main`.

- [ ] <check 1>
- [ ] <check 2>
- [ ] <check 3>
```

Derive the checks from the build targets the spec touches. **If `docs/specs/_playbook/gates.md` exists**, reference its named blocks instead of copying them: `- [ ] gate: landing` (several: `gate: landing, backend`), then add a check only when this feature has a risk the gate misses, and name the exact test file or command. Most specs need none. Never add a full suite, a wide integration sweep, a timing or a repeated run that the gate leaves out. `spec.ts gates <spec-name>` expands them at PR time, and the doctor flags unknown gate names. Otherwise, if the project defines canonical checks (a `.claude/` convention, a CI manifest), use those; otherwise default, per touched module, to — tests pass · lint + typecheck/compile · any feature-specific e2e. List the concrete checks; don't leave placeholders. When you find yourself writing the same block a second spec already has, move it into `gates.md`.

#### `docs/specs/$ARGUMENTS/code-map.md`

Scaffold empty with this content:

```markdown
# Code Map — [Feature Name]

Load-bearing files this spec depends on or introduces. Only list files a new agent
needs to know exist to navigate the code — not every file that's touched.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|

## External references

-
```

Tables are empty at spec birth. `update.md` fills them in as load-bearing files are introduced during execution.

#### `docs/specs/$ARGUMENTS/phases/phase-<N>-<slug>.md` (flat file shape)

One file per phase that chose flat-file shape in the approved plan. The **Outcome** line is for the user, not the engineer: what changes for them, then cost and risk, with no file names, commands or jargon. Its first sentence is what the status table shows. Content template:

```markdown
---
needs: [<phase ids, spec#phase, or a whole spec (also one still in prep) that must land first; [] if none>]
needs-merged: [<phases whose merge must be proven first; omit if none>]
needs-deployed: [<phases that must be deployed first; omit if none>]
same-files-as: [<phases editing the same files; omit if none>]
pr: <PR group label; omit for a task phase>
shape: <archetype name from archetypes.md; omit if none fits>
work: <design | code | setup | check | ask>
code: <true for code, false for every other kind>
why: { "2": "CSV headers for the importer" }  # one line per explained wait, omit when unused
gate: <design | outward; omit unless a person must approve>
---

# Phase <N> — <Name>

**Goal:** <one-sentence phase goal>

**Outcome:** <plain words: what changes for the user · cost · risk>

**Files to touch:**
- <path/to/file>
- <path/to/file>

## Implementation guidance

<prose: how to approach this phase, how the files relate, any phase-specific nuances,
reasoning behind the planned approach>

## Deliverables

- [ ] <specific deliverable 1>
- [ ] <specific deliverable 2>
- [ ] <specific deliverable 3>

## Phase-local notes

<gotchas or context that only matter for this phase — anything forward-propagating
will move to the ledger during execution>
```

#### `docs/specs/$ARGUMENTS/phases/phase-<N>-<slug>/plan.md` (folder shape)

For phases that chose folder shape in the approved plan, create the folder and put the equivalent content in `plan.md`. Supplementary files (tier breakdowns, wireframes, fixture notes) can be scaffolded alongside `plan.md` if you already know at planning time what they'll contain — otherwise leave the folder with only `plan.md` and add supplementary files during execution.

#### With the board on

Use the crew prediction returned with the draft result. Explain the first useful outcome, any release loop and who must handle skipped tasks. A new plan still needs its review. Keep preferred order separate from prerequisites.

When `spec.ts settings` says `board record on`, the plan is written in one batch with `plan apply` ([Plan changes](plan-changes.md)):

1. **Phase files hold the prose.** Write each from the template above, but leave `needs`, `needs-merged`, `needs-deployed`, `same-files-as`, `why` and `pr` out of the frontmatter (`work`, `gate`, `code`, `due`, `shape` and `playbook` stay), and put this sentence where the Deliverables list was: ``The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.``
2. **Don't write `progress.md`.** `plan apply` writes its stub.
3. **Write the draft** to your scratchpad as JSON, one entry per phase, in order:
   ```json
   { "phases": [
     { "id": "1", "title": "Sample export", "outcome": "The team has a sample CSV.", "file": "phases/phase-1-sample.md",
       "work": "setup", "code": false, "needs": [], "tasks": ["Get a sample export"] },
     { "id": "2", "title": "Importer", "outcome": "The importer reads the sample.", "file": "phases/phase-2-import.md",
       "work": "code", "code": true, "needs": ["1"], "why": { "1": "CSV headers for the importer" },
       "pr": "A", "tasks": ["Read rows by column name"] }
   ] }
   ```
   Give every phase [its kind](layout.md#work-kinds) and explicit `needs` (`[]` when independent). The tool derives `code` if omitted. Use `needsMerged`, `needsDeployed`, `sameFilesAs`, `pr` and `gate` where applicable. For `"gate": "design"` include a task like `"Gate: design agreed with the owner"`. The tool assigns task ids `<phase>.<n>`.
4. **[Apply the plan](tools/plans.md#join)** with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts plan apply <name> --file <draft.json>`. It checks the draft as the doctor checks a plan (edges that resolve, no `needs` cycle, each phase file present), writes it to the record and writes the stub `progress.md`. Pass its line on. Correct a rejected draft or a missing file before trying again. If a board send is uncertain, inspect the original plan and local progress file first. Preserve both and report any conflict. Never switch a board plan to files because origin is unreachable.

#### `docs/specs/$ARGUMENTS/ledger/INDEX.md`

Scaffold with header only:

```markdown
# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per ledger entry with its
`[applies-to]` scope tag. See the spec skill's `references/ledger.md` for entry format and filtering rules.

## Gotchas

## Principles

## Domain

## Decisions

## Workarounds
```

Section headings are free-form — add new ones (e.g., `## Research findings`) as new kinds of entries emerge during execution.

#### `.gitattributes` (repo root)

Parallel worktrees can append different rows to the same ledger `INDEX.md`. Union merge keeps both sides in local merges. GitHub's PR check can still show a conflict until main is merged in. If either rule below is missing, leave the root file untouched during spec creation. Mention the missing rule once for the next implementation change. The documentation publisher only accepts spec files.

```gitattributes
docs/specs/**/INDEX.md merge=union
*/docs/specs/**/INDEX.md merge=union
```

The second line covers specs under a subproject (`landing/docs/specs/`). Union merge can duplicate a row both sides edited; the doctor flags duplicate and dangling rows.

## Files NOT scaffolded at birth

These appear on-demand later:

- `in-flight/phase-<N>.md` — created by `handoff.md` when that phase has pending state to capture
- `reviews/` — created on first collegium review via `review.md`
- `research/` — created on first deep-research output
- Supplementary files inside folder-shape phase folders — added during execution as needed
- Individual `ledger/<kind>-<slug>.md` entries — created during `update.md` or `handoff.md` when learnings emerge

Do not pre-create empty instances of these.
