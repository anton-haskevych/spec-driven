# Write an approved plan

Follow [create §6](../create.md#6-write). For a board plan read [With the board on](#with-the-board-on) before writing phase files. It replaces `progress.md` and comes last, once every other file is there. For a plan in files write all of them, skip that section and [check them together](tools/checks.md#check-edited-files-together) once `progress.md` is there. Before that the check sees no phases. Preserve prep work. When the files and any board plan are ready, return to [After writing](../create.md#after-writing).

#### `docs/specs/<name>/CLAUDE.md`

Fill the relation fields from prep's overlap findings (see `prep.md` → *Overlap check*). Without prep, run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts graph files <the files this spec will touch>` first. Declare only relations this spec owns ([Relations between specs](layout.md#relations-between-specs)), and drop any field that stays empty. A spec this one needs that doesn't exist yet is spun off, one seed and one launch each ([Spin-off](spin-off.md)), never hand-written as a stub brief here; then `needs: [<it>]` on the phases that wait.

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

## Requested deliverables

- [D1] <a result the user asked for, in their words. Its conditions and parts stay in this line. Keep prep's labels. Leave the section out when the plan is just the one thing they asked for>

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent from prep (present when prep ran) |
| `seed.md` | Where the spec came from (only when another spec started it) |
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

#### `docs/specs/<name>/design.md`

Cover purpose, problem, audience, decisions table from *Decide*, core flow, screen states and wireframes or system diagrams from *Design*. Include user-facing copy by state, edge cases and relevant UX rationale.

#### `docs/specs/<name>/technical.md`

Describe API contracts (endpoints and request/response shapes), data models, schema changes, architecture (file tree, routing, state management), constants (copy, config, enums) and integrations. Where they matter, add what was measured (source, date, conditions, how sure), limits and exactly what each covers, options still open and what would change the decision.

#### `docs/specs/<name>/progress.md`

**Thin index only.** Short, scannable, pointer-driven.

```markdown
# [Feature Name] — Progress

> Phase details live in `phases/phase-<N>-<slug>.md` or `phases/phase-<N>-<slug>/plan.md`.
> Use `ledger/` for lessons, `in-flight/phase-<N>.md` for pending state and `pr-opening.md` for checks.
> Keep session logs, handoffs and verification steps out of this index.

## Success metrics

- [what we'll measure]

## Phases

- [ ] Phase 1 — <Name> → `phases/phase-1-<slug>.md`
- [ ] Phase 2 — <Name> → `phases/phase-2-<slug>.md`
- [ ] Phase 3 — <Name> → `phases/phase-3-<slug>/plan.md`
- ...
```

**Do NOT add** Implementation Notes sections, TODO Later sections, Decisions tables, sub-checkboxes, or session logs to this file. Those live elsewhere per the [layout](layout.md#progressmd-rules).

#### `docs/specs/<name>/pr-opening.md`

The PR-readiness gate — **not a phase**. Two sections only; keep the whole file tight. Skip this file when no phase builds code.

```markdown
# PR Opening — [Feature Name]

## Spec state

> Under 20 lines. The suggested PR split, then one `PR #<n> · <branch>` line per PR,
> added once when it opens, and merge records. Phases done / left are not written
> here: progress.md, status and the board show them.

<N> code-only phases planned. Suggested PR split: <the PR groups agreed with the phases>.

## Pre-PR checks

Scoped to the subprojects this spec touches (derive from `code-map.md`). Tick each
before opening the PR — never straight to `main`.

- [ ] <check 1>
- [ ] <check 2>
- [ ] <check 3>
```

Derive the checks from the build targets the spec touches. **If `docs/specs/_playbook/gates.md` exists**, reference its named blocks instead of copying them: `- [ ] gate: landing` (several: `gate: landing, backend`), then add a check only when this feature has a risk the gate misses, and name the exact test file or command. Most specs need none. Never add a full suite, a wide integration sweep, a timing or a repeated run that the gate leaves out. `spec.ts gates <spec-name>` expands them at PR time, and the doctor flags unknown gate names. Otherwise, if the project defines canonical checks (a `.claude/` convention, a CI manifest), use those; otherwise default, per touched module, to — tests pass · lint + typecheck/compile · any feature-specific e2e. List the concrete checks; don't leave placeholders. When you find yourself writing the same block a second spec already has, move it into `gates.md`.

#### `docs/specs/<name>/code-map.md`

Start with empty tables. Update fills them as load-bearing files appear.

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

#### `docs/specs/<name>/phases/phase-<N>-<slug>.md` (flat file shape)

One file per phase that chose flat-file shape in the approved plan. The **Outcome** line is for the user, not the engineer: what changes for them, then cost and risk, with no file names, commands or jargon. Its first sentence is what the status table shows. Content template:

```markdown
---
needs: [<phase ids, spec#phase, or a whole spec (also one still in prep) that must land first; [] if none>]
needs-merged: [<code phases whose merge must be proven first; omit if none>]
needs-deployed: [<code phases that must be deployed first; omit if none>]
same-files-as: [<phases editing the same files; omit if none>]
pr: <PR group label; code only>
shape: <archetype name from archetypes.md; omit if none fits>
work: <one work kind from the phase layout>
code: <true for code, false for every other kind>
why: { "2": "CSV headers for the importer" }  # one line per explained wait, omit when unused
gate: <design on design or outward on setup, only with an approval task>
---

# Phase <N> — <Name>

**Goal:** <one-sentence phase goal>

**Outcome:** <plain words: what changes for the user · cost · risk>

**Files to touch:**
- <path/to/file>
- <path/to/file>

## Implementation guidance

<the opening paragraph, see below>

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

##### The opening paragraph

The first paragraph of *Implementation guidance* has to do when the reader has nothing else. Say what to decide or build, for whom and what goes wrong for them today, which limits apply to what, which evidence counts and how old it is, what would change the decision, and who uses the result. Name an idea nobody agreed to as a proposal. Link evidence the reader must open and say why. Mark other links as background. Leave out what doesn't apply. A small change needs a sentence.

```markdown
Choose the parser for supplier price lists, because two shops showed last month's prices for a day. The 2-second limit covers the upload page only, a nightly import may take longer. The [failed files](../technical.md#failed-files) are from March, before suppliers added currencies, so test new ones too. The streaming parser is a proposal. Keep the current one if it reads all of them. Phase 3 builds its error messages on your list of failures. Background: [parser survey](../research/2026-04-02-wave-1-parsers.md).
```

#### `docs/specs/<name>/phases/phase-<N>-<slug>/plan.md` (folder shape)

For phases that chose folder shape in the approved plan, create the folder and put the equivalent content in `plan.md`. Supplementary files (tier breakdowns, wireframes, fixture notes) can be scaffolded alongside `plan.md` if you already know at planning time what they'll contain — otherwise leave the folder with only `plan.md` and add supplementary files during execution.

#### `docs/specs/<name>/ledger/INDEX.md`

Use these initial headings and add others when needed. Follow the [ledger format](ledger.md).

```markdown
# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
## Principles
## Domain
## Decisions
## Workarounds
```

#### `.gitattributes` (repo root)

Parallel worktrees can append different rows to the same ledger `INDEX.md`. Union merge keeps both sides in local merges. GitHub's PR check can still show a conflict until main is merged in. If either rule below is missing, leave the root file untouched during spec creation. Mention the missing rule once for the next implementation change. The documentation publisher only accepts spec files.

```gitattributes
docs/specs/**/INDEX.md merge=union
*/docs/specs/**/INDEX.md merge=union
```

The second line covers specs under a subproject (`landing/docs/specs/`). Union merge can duplicate a row both sides edited; the doctor flags duplicate and dangling rows.

## Files NOT scaffolded at birth

Create files only when needed. Handoff records pending state in `in-flight/phase-<N>.md`. Review creates `reviews/`, research creates `research/`, execution adds phase supplements and update or handoff writes `ledger/<kind>-<slug>.md`.

Do not pre-create empty instances of these.

## With the board on

Use the crew prediction returned with the draft result. Explain the first useful outcome, any release loop and who must handle skipped tasks. A new plan still needs its review. Keep preferred order separate from prerequisites.

When `spec.ts settings` says `board record on`, the plan is written in one batch with `plan apply` ([Plan changes](plan-changes.md)):

1. **Phase files hold the prose.** Write each from the template above, but leave `needs`, `needs-merged`, `needs-deployed`, `same-files-as`, `why` and `pr` out of the frontmatter (`work`, `gate`, `code`, `due`, `shape` and `playbook` stay), and put this sentence where the Deliverables list was: ``The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.``
2. **Don't write `progress.md`.** `plan apply` writes its stub.
3. **Write the draft** to your scratchpad as JSON, one entry per phase, in order:
   ```json
   { "phases": [
     { "id": "1", "title": "Sample export", "outcome": "The team has a sample CSV.", "file": "phases/phase-1-sample.md",
       "work": "setup", "code": false, "needs": [], "tasks": ["Get a sample export"] },
     { "id": "2", "title": "Identify dates", "outcome": "We know which date parser to build.", "file": "phases/phase-2-dates.md",
       "work": "check", "needs": ["1"], "tasks": ["Read one unambiguous date in the sample and record whether day or month comes first"] },
     { "id": "3", "title": "Import preview", "outcome": "The owner agrees on the preview.", "file": "phases/phase-3-preview.md",
       "work": "design", "gate": "design", "needs": ["1"], "why": { "1": "Sample columns for the preview layout" }, "tasks": ["Draft the preview", "Gate: owner approves the preview"] },
     { "id": "4", "title": "Importer", "outcome": "The importer previews the sample.", "file": "phases/phase-4-import.md",
       "work": "code", "needs": ["1", "2", "3"], "why": { "1": "CSV headers for the importer", "2": "Date format for the parser" },
       "pr": "A", "tasks": ["Read rows by column name", "Parse dates in the recorded order", "Show the approved preview"] },
     { "id": "4a", "title": "Pilot team", "outcome": "We know who gets access first.", "file": "phases/phase-4a-team.md",
       "work": "ask", "needs": [], "tasks": ["Ask the owner which team gets the pilot"] },
     { "id": "5", "title": "Enable imports", "outcome": "The team can import files.", "file": "phases/phase-5-enable.md",
       "work": "setup", "gate": "outward", "needs": ["4a"], "needsDeployed": ["4"], "tasks": ["Gate: owner approves activation", "Enable imports for the pilot team"] }
   ] }
   ```
   Give every phase [its kind](phases.md#work-kinds) and explicit `needs` (`[]` when independent). The tool derives `code` if omitted. Use `needsMerged`, `needsDeployed`, `sameFilesAs`, `pr` and `gate` where applicable. Here only activation needs the pilot team’s name. The importer can ship before that answer. The tool assigns task ids `<phase>.<n>`.
4. **[Apply the plan](tools/plans.md#join)** with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts plan apply <name> --file <draft.json>`. It checks the draft as the doctor checks a plan (edges that resolve, no `needs` cycle, each phase file present), saves it for the record and writes the stub `progress.md`. Pass its line on. Correct a rejected draft or a missing file before trying again. After an interruption run it again with the same draft: it finds what was saved. If a board send is uncertain, inspect the original plan and local progress file first. Preserve both and report any conflict. Never switch a board plan to files because origin is unreachable.
