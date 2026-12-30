# Create Mode

## Overview

Check for an existing plan first. If one exists, say so and stop. Only a revision the user authorizes separately goes to update. For a new plan, register the spec, reuse the brief, research and decisions from prep in this chat, or discover the requirements with the user. Get approval for the design and phases before writing the plan.

Check the spec, commit its files and report the publication result. Offer independent review first unless the user skipped it. If selected, send it once and stay out of the panel. Creating a plan grants no permission to implement it.

## Process

Use creation for a new plan only. An existing plan changes through [the revision flow](references/plan-changes.md#revise-existing-work-together) in update. Keep the original authoring and approval steps for a new one.

**Register the session** so the sessions executing this spec see a plan is being written: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts session register create <name> --title "create <name>"` ([session details](references/tools/sessions.md#sessions)). It first brings the default branch, when this checkout has it, up to origin's, so you read today's specs and not those of an old main. In a worktree it leaves the files alone. Report its lines. A `main folder:` line warns that files here may be stale. Report it and check this plan against origin before relying on it. Leave other plans alone. Follow [Send to origin](references/send.md) for a conflict reported by this plan's publication. `The board is off here` means that nobody else sees this session, so carry on. Without Bun, skip it.

**Then look for a plan again**, because registration can bring one in: `docs/specs/<name>/progress.md`, and with the board on `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts plan show <name>`. If either has one, print SKILL.md's refusal for `create` and stop. `phases/` without a plan means that an earlier create stopped while it wrote. Keep those files. Compare them with the stub `CLAUDE.md`, `design.md` and `technical.md`, because phases can be missing. Then confirm the phases with the user and finish at stage 6.

Before saving each set of edits, [check the changed files together](references/tools/checks.md#check-edited-files-together).

Work through these 6 stages **interactively**. Ask clarifying questions at each stage — don't generate boilerplate. Use AskUserQuestion for key decisions.

### 1. Discover

Understand the problem space before designing anything.

**[Project playbooks](references/tools/checks.md#tag-playbooks) first.** If the spec folder exists (prep ran), run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts playbooks <name>`. Otherwise read the `docs/specs/_playbook/*.md` files whose `match:` fits the taxonomy values you expect to write. A matching playbook's rules (phase shapes, what "done" means, which skill to load) shape every stage below.

**First, check for prep output.** If `docs/specs/<name>/product-brief.md` exists, prep already did the reconnaissance — load it instead of cold-exploring:

- Read `product-brief.md` — the frozen business intent (who/what/why, the real change, out of scope).
- Read the stub `CLAUDE.md` — the results they asked for, limits and evidence that the brief leaves out. A stub without them: read `seed.md` if there is one.
- Read every snapshot in `docs/specs/<name>/research/` — verified, file-referenced codebase ground truth from the recon waves.
- This **is** your Discover. Do not re-run a cold codebase sweep. Trust the brief for the *what/why* and the research for the *how*.
- If this chat hasn't seen the user confirm the brief, show it and wait for that first. If the research leaves the change or its craft open, go back to [prep](prep.md) for the gap.
- Confirm your understanding back to the user in 2–3 bullets, then move to Decide. The brief and research carry into every later stage — decisions, technical contracts, and phase plans all cite them.

**A `seed.md` or research, but no brief?** Prep isn't finished. Read [prep.md](prep.md) whole and follow it from its precondition check, then come back here.

**No prep output?** Cold-discover. For a non-trivial change, recommend prep first:

> For a change this size, `/spec prep <name>` grounds the spec in a reconnaissance pass before we write it — want that, or proceed cold?

If proceeding cold, ask about:
- What problem does this solve? Who feels the pain today?
- Who are the target users?
- What do they do today without this feature? (workarounds, manual steps)
- Are there hard constraints? (timeline, cost, dependencies, compliance) Note what each limit covers and what it doesn't.
- What has been measured or tried? Note source, date and conditions.
- Is this a new surface or an extension of something existing?

Look for a card that already asks for this: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list <key words> --json`. Keep its original words, and link it at stage 6.

Search the codebase for related files and domain terms. Read the project's `CLAUDE.md` files for architecture and conventions, and existing specs in `docs/specs/` for tone.

Adapt your technical vocabulary to match the project's stack and patterns. Keep every result they ask for, technical ones too, and let later corrections replace earlier words.

### 2. Decide

Walk through key design decisions. For each decision:
- Present 2-3 options with concrete tradeoffs
- Ask the user to pick (use AskUserQuestion)
- Record the decision, what was chosen, why, and the strongest rejected alternative. An idea nobody agreed to stays a proposal

Build a decisions table:

```markdown
| Decision | What we chose | Rejected alternative | Why |
|----------|---------------|----------------------|-----|
| ... | ... | ... | ... |
```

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

Ask: "Does this flow feel right? Anything missing?" Wait for the answer. The user approves the design before you plan its phases.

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

**Plan one result at a time.** Choose one [work kind](references/phases.md#work-kinds) per phase and put `work` in the [draft](references/templates.md) or file. For example, getting the sample, building the importer and telling the owner are separate phases. Decide [which phase waits](references/phases.md#which-phase-waits) before agreeing the order. For each design or code wait on setup, check or ask, name the input in `why`. If only release needs it, let setup wait and keep building.

Apply the [check rule](references/phases.md#when-a-check-earns-a-phase) before proposing phases. Keep branch QA with implementation or in [PR checks](references/writing.md#pr-openingmd-semantics). Omit waiting periods. For each proposed observation name the later phase and the choice it makes from the answer.

For each planned phase, prepare:
- **Phase goal** — what this phase delivers
- **Edges** — `needs`, `needs-merged`, `needs-deployed`, `same-files-as`, and (for code only) a `pr` group, in the phase file's frontmatter ([Phase edges](references/phases.md#phase-edges)), or in the draft when the board is on ([board draft](references/templates.md#with-the-board-on)). Parallelism is computed from these; don't list it by hand.
- **Approval** — follow [Phase edges](references/phases.md#phase-edges). Put a `Gate:` task naming the decision and approver in design before implementation or setup before the outward action. Give the phase the matching `gate`. Keep code free of approval tasks.
- **Shape** — read [archetypes.md](archetypes.md), plus `docs/specs/_playbook/archetypes.md` if the project has one. When a phase follows a known shape (harness-first, guardrail-alone, expand-bake-contract, …), set `shape: <name>` in its frontmatter and apply that shape's edges and traps.
- **Files to touch** — paths that will be edited or created
- **Implementation guidance** — [what a fresh worker needs first](references/templates.md#the-opening-paragraph), then how to approach the work and how the files relate
- **Sub-checkboxes** — specific, concrete deliverables. In a code phase **each is sized to one TDD commit** (red test → change → green → commit; functional and tested at every step). For other kinds, each action leaves evidence someone can inspect. The task that delivers a requested result ends with its label, `[D1]`.
- **Phase-local notes** — gotchas or context that only matter for this phase (forward-propagating notes go to the ledger later)

Order phases by dependency and by any hard safety rule (e.g. close a security hole before the surface that exposes it becomes reachable). Note which phases are mutually independent — that's the natural PR split (groundwork / inert / refactor phases as one PR, the "turns it on" phases as another). Record the suggested split and branch plan in `pr-opening.md`, never in a phase.

**Recurring lessons become guards.** Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons candidates <the files this spec will touch>`. Each candidate is a codebase lesson that has hit 3+ specs with no guard. When this spec touches its paths and the guard is small, propose a guardrail phase that makes the lesson impossible. Guardrails ship in their own PR (`pr:` group). When that phase lands, set the lesson's `enforced-by:` to the check's path; recall then stops showing it.

**Choose phase shape now** (per phase):

- **Default shape: flat file.** `phases/phase-<N>-<slug>.md`. Use this for phases where a single file holds everything comfortably.
- **Folder shape at birth.** `phases/phase-<N>-<slug>/plan.md` plus supplementary files — only when complexity is obvious at planning time (multi-tier phases, known sub-plans/wireframes that don't fit inline, fixture/scratch files alongside the plan).

Default to flat file unless the phase clearly warrants a folder.

**Slug rules:** each phase needs a short, unique, descriptive kebab-case slug (e.g., `canonical-schema`, `migration-runner`, `csv-import`).

#### Cut what nobody asked for

Do this once, before you show the design and phases. Read your draft line by line.

1. **List** for yourself every part the user didn't ask for, and everything that stops, limits, delays, checks, measures, warns, reports or asks for approval. Give each the first reason that is true:
   - **Asked.** They asked for it, a project playbook requires it, or something they asked for doesn't work without it. What you proposed counts only if they agreed to that part.
   - **Helps.** It makes the result better for the people who use it and holds nobody up. A message counts only if its reader would do something different.
   - **Can't be fixed later.** If it goes wrong once, the damage is done. Name the steps that lead there. What can be fixed on the day it happens has no reason here.
   - **None.**
2. **Cut** every "none" and whatever exists only for it. Put nothing in its place. Then compare the phases with everything the user asked for or agreed to, corrections in order. Each result needs a task and evidence that shows it. Restore what is missing or weaker with the smallest change. A comparison they asked for is a `design` result of its own. It can end with “keep what we have”, and no build has to follow. List what they put off, with the reason.

Tests and other ordinary good work belong to the builder. Leave them off the list. Keep the list and its reasons out of the plan.

Under the plan say in one line what you cut, the most important first: `Left out: <a>, <b>. Say "keep <a>" to bring one back.` Don't wait for an answer to it. Skip the line when you cut nothing. Put it in `design.md` too, so nobody adds these again.

### 6. Write

Start once the user agreed on the design and the phases. Read the [file templates](references/templates.md) whole now and create the spec folder from them. First run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts settings`: when it says `board record on`, the plan goes on the board's record, not into files; follow [With the board on](references/templates.md#with-the-board-on), its last section, for `progress.md`, the phase files' frontmatter edges and their Deliverables. Every other file is written from its template. Use the taxonomy values from `SKILL.md` — ask the user when you're unsure between two valid values.

**If the folder already exists from prep** (`status: prep` stub + `product-brief.md` + `research/`): do not refuse and do not discard prep's work. Keep `product-brief.md` and `research/` untouched and scaffold the remaining files. Move what the stub keeps for the plan into `design.md`, `technical.md` and the phases that need it, then replace the stub `CLAUDE.md` with the full template, *Requested deliverables* included (this moves the stage from prep to draft; the `status:` value follows SKILL.md → *Stage vs. status*). `design.md`'s problem statement should build on `product-brief.md`; `technical.md` and the phase plans should cite the `research/` snapshots as their ground truth.

**A card already asks for this?** Link it once `CLAUDE.md` is written and before the plan goes on the board: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card cover <id> <name>`, or `card import <slug> --cover <name>` for a card file. One that covers the spec already stays as it is. With the board off, close a card file as [card.md](card.md) says.

Follow the templates to their end, with the board step only when the board is on, including its recovery. Before the plan is saved, check the written files once against the conversation: each result, limit, piece of evidence and correction. Then return here.

## After writing

Once the spec files are created, send them: commit this spec's folder only (`git add docs/specs/<name>/`, then `git commit -m "[create] <name>" -- docs/specs/<name>/`, plus both paths of any card file this session moved), never a bare `git commit`, since the main checkout often holds another spec's docs or what the user staged. Pass each moved card path with `--also <path>` to publication and close. Then [*Send to origin*](references/send.md), and print `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <spec-name>`'s sentence (SKILL.md → *Reports*).

End with SKILL.md → *Next sessions*, with this spec's review at 1 unless the user explicitly skips it. For that selection or a direct review request, follow [Sending a review](SKILL.md#sending-a-review) for `launch review <spec>`. Stay in the author role. List project docs the feature touches under `Say if wrong:` above the block.

## Style guide

- Wireframes should be detailed enough to implement from
- Copy should be final-draft quality, not placeholder
- Adapt tone and depth to the project — a startup MVP spec reads differently from an enterprise feature spec
