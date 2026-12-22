# Create Mode

You are guiding a full product spec session for `$ARGUMENTS`. The output is a structured spec folder at `docs/specs/$ARGUMENTS/` following the layout defined in `SKILL.md`.

## Process

Use creation for a new plan only. An existing plan changes through [the revision flow](SKILL.md#revise-existing-work-together) in update. Keep the original authoring and approval steps for a new one.

**Private isolated planning only.** When an authorized private planning request directs you here, keep prep and create in the same author conversation. Use the file templates below. Preserve the approved brief, research and decisions. Add findings in new snapshots. Keep all deliverables open. Present the design, flow and phase order together when the user can decide them together. Resolve material changes and use the exact agreed draft for creation. Stop if the user pauses or the inputs change. Skip sync, registration, board commands, root edits, manual staging and manual pushes. A joined plan needs its own verified board route.

Offer independent review once. Keep a local invitation local. In an authorized managed file project, give the verified destination and distinguish delivery alone from delivery with fresh review. After selection, deliver only within that scope and verify the result before handing off. Never ask again to cover a missing acknowledgement. Preserve the original attempt and reconcile it. This exception grants no access through the [public entry](native-entry.md#local-planning).

**Sync first:** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts sync-main` brings the default branch, when this checkout has it, up to origin's (a fast-forward, or a merge over spec-doc commits of its own), so you read today's spec, not one left behind on an old main; in a worktree it does nothing. Report its line. A `sync-main:` line ending `— run spec.ts resolve-docs` is a docs conflict with origin: resolve it now, as SKILL.md → *Send to origin* step 3 says, then go on. Any other `sync-main:` line (a local edit in the way, origin unreachable) leaves main as it was: put that line first in your report and say the spec files here may be stale. Without Bun, skip it.

**Register the session**, so the sessions executing this spec see a plan is being written: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts session register create $ARGUMENTS --title "create $ARGUMENTS"` (SKILL.md → *Tools* → Sessions). `The board is off here` or an unreachable origin means nothing to do: carry on.

Work through these 6 stages **interactively**. Ask clarifying questions at each stage — don't generate boilerplate. Use AskUserQuestion for key decisions.

### 1. Discover

Understand the problem space before designing anything.

**Project playbooks first.** If the spec folder exists (prep ran), run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts playbooks $ARGUMENTS`. Otherwise read the `docs/specs/_playbook/*.md` files whose `match:` fits the taxonomy values you expect to write. A matching playbook's rules (phase shapes, what "done" means, which skill to load) shape every stage below.

**First, check for prep output.** If `docs/specs/$ARGUMENTS/product-brief.md` exists, prep already did the reconnaissance — load it instead of cold-exploring:

- Read `product-brief.md` — the frozen business intent (who/what/why, the real change, out of scope).
- Read every snapshot in `docs/specs/$ARGUMENTS/research/` — verified, file-referenced codebase ground truth from the recon waves.
- This **is** your Discover. Do not re-run a cold codebase sweep; the waves already located the seam, the reuse, and the blast radius. Trust the brief for the *what/why* and the research for the *how*.
- Confirm your understanding back to the user in 2–3 bullets, then move to Decide. The brief and research carry into every later stage — decisions, technical contracts, and phase plans all cite them.

**Only a `seed.md`?** Another session spun this spec off and prep hasn't run: run prep first (prep.md → *Exists, seeded*).

**No prep output?** Cold-discover. For a non-trivial change, recommend prep first:

> For a change this size, `/spec prep $ARGUMENTS` grounds the spec in a reconnaissance pass before we write it — want that, or proceed cold?

If proceeding cold, ask about:
- What problem does this solve? Who feels the pain today?
- Who are the target users?
- What do they do today without this feature? (workarounds, manual steps)
- Are there hard constraints? (timeline, tech debt, dependencies, compliance)
- Is this a new surface or an extension of something existing?

Search the codebase to understand what exists:
- `Glob` for related files, components, handlers, models
- `Grep` for related domain terms
- `Read` existing specs in `docs/specs/` for context, tone, and conventions
- `Read` project-level `CLAUDE.md` files to understand architecture, conventions, and stack

Adapt your technical vocabulary to match the project's stack and patterns.

### 2. Decide

Walk through key design decisions. For each decision:
- Present 2-3 options with concrete tradeoffs
- Ask the user to pick (use AskUserQuestion)
- Record the decision, what was chosen, why, and the strongest rejected alternative

Build a decisions table:

```markdown
| Decision | What we chose | Rejected alternative | Why |
|----------|---------------|----------------------|-----|
| ... | ... | ... | ... |
```

Fill in **real** tradeoffs — not placeholder rows.

**Every mechanism-level choice is a decision** — how the feature reads/writes data, schedules work, sends notifications, records metrics, serializes, retries, caches, or where new classes live. For each, the null hypothesis "reuse the existing mechanism X" must appear as a considered alternative (search the codebase for how that concern is solved today before deciding). This applies equally to choices *inherited* from code the spec extends or extracts — "the existing code already does it this way" is provenance, not a decision. A mechanism choice with no rejected alternative is an undecided decision; the review panel's prior-art-reviewer flags these.

### 3. Design

Generate the UX spec:
- **ASCII wireframes** for every distinct screen state
- **Copy** — actual words the user will see, not "descriptive placeholder text"
- **UX flows** — step-by-step what happens when the user interacts
- **Edge cases** — what happens when data is missing, actions are undone, errors occur

For non-UI features (APIs, infrastructure, backend systems), replace wireframes with:
- **System diagrams** (ASCII flow diagrams)
- **Request/response examples**
- **State machine diagrams** where applicable

Ask: "Does this flow feel right? Anything missing?"

### 4. Architect

Define the technical approach:
- **API contracts** — endpoint, method, request/response shapes
- **Data models** — new fields, entities, schema changes
- **File tree** — where new code lives (follow the project's existing architecture)
- **Integration points** — what existing code is touched

Before writing this section, read the project's `CLAUDE.md` and any subsystem-level docs to understand:
- Architecture patterns (hexagonal, MVC, microservices, etc.)
- State management approach
- Testing conventions
- Code organization rules

Mirror the project's patterns — don't impose new ones.

### 5. Plan — the phasing gate

Draft the implementation phases, **then stop and agree on them with the user before writing any spec file.** Phasing is the skeleton the whole spec hangs on — cheap to reshape now, expensive later. Present the phase list and the sequencing; if the user says "your judgment," proceed without further questions. **Each phase becomes its own entry inside `phases/`** — not a section in `progress.md`.

**Every phase ships something — a hard rule:**

- A **code phase** (the default) is a unit of *code that ships* — a change set that leaves the codebase functional and tested at its end.
- A **task phase** (`code: false`) is work outside the repo that produces something real: a published page or post, a recorded video, sent emails, a signed agreement. Use it when the spec's value depends on that work (record the interview → build the page → publish and distribute). Its sub-checkboxes are concrete actions with a visible result, not TDD commits. If a task needs code, that part is its own code phase, linked by `needs`.
- **Never create a "Verification" phase, a "Manual QA" phase, or an "Open PR" phase.** Verification, QA, and PR-opening are not phases — they live in `pr-opening.md` (scaffolded below; semantics in `SKILL.md`). If you're about to write "Phase N — Verification," stop: that content is `pr-opening.md`'s pre-PR checks.

For each planned phase, prepare:
- **Phase goal** — what ships at the end of this phase
- **Edges** — `needs`, `needs-deployed`, `same-files-as`, and a `pr` group, in the phase file's frontmatter (SKILL.md → *Phase edges*), or in the draft when the board is on (§6 → *With the board on*). Parallelism is computed from these; don't list it by hand.
- **Gate** — `gate: design` when the user must agree a design before it's built, `gate: outward` when the phase publishes, sends or deploys on their word (SKILL.md → *Phase edges*). Add a `- [ ] Gate: <what is approved, by whom>` deliverable at the point the approval is needed. Most phases have no gate.
- **Shape** — read [archetypes.md](archetypes.md), plus `docs/specs/_playbook/archetypes.md` if the project has one. When a phase follows a known shape (harness-first, guardrail-alone, expand-bake-contract, …), set `shape: <name>` in its frontmatter and apply that shape's edges and traps.
- **Files to touch** — paths that will be edited or created
- **Implementation guidance** — prose: how to approach the work, how the files relate, phase-specific nuances
- **Sub-checkboxes** — specific, concrete deliverables. In a code phase **each is sized to one TDD commit** (red test → change → green → commit; functional and tested at every step). In a task phase each is one action whose result someone can see.
- **Phase-local notes** — gotchas or context that only matter for this phase (forward-propagating notes go to the ledger later)

Order phases by dependency and by any hard safety rule (e.g. close a security hole before the surface that exposes it becomes reachable). Note which phases are mutually independent — that's the natural PR split (groundwork / inert / refactor phases as one PR, the "turns it on" phases as another). Record the suggested split and branch plan in `pr-opening.md`, never in a phase.

**Recurring lessons become guards.** Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons candidates <the files this spec will touch>`. Each candidate is a codebase lesson that has hit 3+ specs with no guard. When this spec touches its paths and the guard is small, propose a guardrail phase that makes the lesson impossible. Guardrails ship in their own PR (`pr:` group). When that phase lands, set the lesson's `enforced-by:` to the check's path; recall then stops showing it.

**Choose phase shape now** (per phase):

- **Default shape: flat file.** `phases/phase-<N>-<slug>.md`. Use this for phases where a single file holds everything comfortably.
- **Folder shape at birth.** `phases/phase-<N>-<slug>/plan.md` plus supplementary files — only when complexity is obvious at planning time (multi-tier phases, known sub-plans/wireframes that don't fit inline, fixture/scratch files alongside the plan).

Default to flat file unless the phase clearly warrants a folder.

**Slug rules:** each phase needs a short, unique, descriptive kebab-case slug (e.g., `canonical-schema`, `migration-runner`, `csv-import`). Pick distinct slugs; only ask the user to disambiguate if two are genuinely ambiguous.

No "Phase 1: TBD" — every phase describes a specific deliverable before you write it.

### 6. Write

Create the spec folder with the full file set below. First run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts settings`: when it says `board record on`, the plan goes on the board's record, not into files; follow *With the board on* below for `progress.md`, the phase files' frontmatter edges and their Deliverables. Every other file is written as below. Use the taxonomy values from `SKILL.md` — ask the user when you're unsure between two valid values.

**If the folder already exists from prep** (`status: prep` stub + `product-brief.md` + `research/`): do not refuse and do not discard prep's work. Keep `product-brief.md` and `research/` untouched, overwrite the stub `CLAUDE.md` with the full version below (this moves the stage from prep to draft; the `status:` value follows SKILL.md → *Stage vs. status*), and scaffold the remaining files. `design.md`'s problem statement should build on `product-brief.md`; `technical.md` and the phase plans should cite the `research/` snapshots as their ground truth.

#### `docs/specs/$ARGUMENTS/CLAUDE.md`

Fill the relation fields from prep's overlap findings (see `prep.md` → *Overlap check*). Without prep, run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts graph files <the files this spec will touch>` first. Declare only relations this spec owns (SKILL.md → *Relations between specs*), and drop any field that stays empty. A spec this one needs that doesn't exist yet is spun off, one seed and one launch each (prep.md → *Spin-off*), never hand-written as a stub brief here; then `needs: [<it>]` on the phases that wait.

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

**Do NOT add** Implementation Notes sections, TODO Later sections, Decisions tables, sub-checkboxes, or session logs to this file. Those live elsewhere per the layout in `SKILL.md`.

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

One file per phase that chose flat-file shape in *Plan — the phasing gate*. The **Outcome** line is for the user, not the engineer: what changes for them, then cost and risk, with no file names, commands or jargon. Its first sentence is what the status table shows. Content template:

```markdown
---
needs: [<phase ids, spec#phase, or a whole spec (also one still in prep) that must land first; [] if none>]
needs-deployed: [<phases that must be deployed first; omit if none>]
same-files-as: [<phases editing the same files; omit if none>]
pr: <PR group label; omit for a task phase>
shape: <archetype name from archetypes.md; omit if none fits>
code: false   # only for a task phase; omit for code phases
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

For phases that chose folder shape in *Plan — the phasing gate*, create the folder and put the equivalent content in `plan.md`. Supplementary files (tier breakdowns, wireframes, fixture notes) can be scaffolded alongside `plan.md` if you already know at planning time what they'll contain — otherwise leave the folder with only `plan.md` and add supplementary files during execution.

#### With the board on

Use the crew prediction returned with the draft result. Explain the first useful outcome, any release loop and who must handle skipped tasks. A new plan still needs its review. Keep preferred order separate from prerequisites.

When `spec.ts settings` says `board record on`, the plan is written in one batch with `plan apply` (SKILL.md → *Plan changes*):

1. **Phase files hold the prose.** Write each from the template above, but leave `needs`, `needs-deployed`, `same-files-as` and `pr` out of the frontmatter (`gate`, `code`, `due`, `shape` and `playbook` stay), and put this sentence where the Deliverables list was: ``The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.``
2. **Don't write `progress.md`.** `plan apply` writes its stub.
3. **Write the draft** to your scratchpad as JSON, one entry per phase, in order:
   ```json
   { "phases": [
     { "id": "1", "title": "<Name>", "outcome": "<the Outcome line>", "file": "phases/phase-1-<slug>.md",
       "needs": [], "needsDeployed": ["<id>"], "sameFilesAs": ["<id>"], "pr": "A", "code": true, "gate": "design",
       "tasks": ["<deliverable 1>", "Gate: design agreed with <who>"] }
   ] }
   ```
   `needs` on every phase (`[]` when none: nothing is implied on the record); leave out the other edges, `pr` and `gate` when they don't apply, and `code` for a code phase. Tasks are plain texts; the tool gives them ids `<phase>.<n>`.
4. **Run** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts plan apply <name> --file <draft.json>`. It checks the draft as the doctor checks a plan (edges that resolve, no `needs` cycle, each phase file present), writes it to the record and writes the stub `progress.md`. Pass its line on. Correct a rejected draft or a missing file before trying again. If a board send is uncertain, inspect the original plan and local progress file first. Preserve both and report any conflict. Never switch a board plan to files because origin is unreachable.

#### `docs/specs/$ARGUMENTS/ledger/INDEX.md`

Scaffold with header only:

```markdown
# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per ledger entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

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

## After writing

Once the spec files are created, send them: commit this spec's folder only (`git add docs/specs/<name>/`, then `git commit -m "[create] <name>" -- docs/specs/<name>/`, plus any backlog file this session moved), never a bare `git commit`, since the main checkout often holds another spec's docs or what the user staged. Then SKILL.md → *Send to origin*, and print `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <spec-name>`'s sentence (SKILL.md → *Reports*).

In ordinary Codex planning, report independent review as the next step and stop here. Otherwise end with SKILL.md → *Next sessions*, with this spec's review at 1: `<spec> review — <title> · current checkout`, launched as `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch review <spec>`. The review is always the next step after create; put an execute row first only when the user says to go ahead without it. Don't ask whether the user is happy with the spec or whether to update project docs: list project docs the feature touches under `Say if wrong:` above the block. The review never runs in this session, even when the user asks for it directly: launch it ([review.md](review.md)).

## Style guide

- Wireframes should be detailed enough to implement from
- Copy should be final-draft quality, not placeholder
- Decisions table entries should capture the *why* — the reasoning matters more than the choice
- Technical sections should be precise — endpoint shapes, field names, types
- Phase deliverables should be specific enough that checking one off is unambiguous
- Phase implementation guidance should explain *how files relate* and *the reasoning behind the approach*, not just restate the checklist
- Adapt tone and depth to the project — a startup MVP spec reads differently from an enterprise feature spec
