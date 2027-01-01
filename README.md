# spec-driven

A spec-driven development toolkit for [Claude Code](https://claude.ai/code). Write specifications first, review them with an expert panel, then implement with confidence.

In [Codex](#codex), you can also plan in your project, oversee a crew, inspect shared work or continue an existing phase locally.

## The workflow

```
Prep → Create → Review → Implement → Update → Handoff → Resume → ...
```

This plugin gives you the complete lifecycle:

| Step | What you do | What the plugin provides |
|------|------------|------------------------|
| **Prep** | `/spec prep my-feature` | Pre-spec reconnaissance. Align on the *real* change, scaffold the folder + a ≤30-line `product-brief.md` (business only, no code), then fan out adaptive recon waves (read-only Explore agents) across two lenses — **implementation** (seam, reuse, blast radius, tests) then **craft** (naming, fixtures, extraction-for-reuse) — locking ground truth into `research/`. One hard stop — right after the brief. |
| **Create** | `/spec my-feature` | Interactive spec creation — decisions, wireframes, API contracts, per-phase plans. Consumes prep's brief + research when present; otherwise cold-discovers. |
| **Review** | `/spec my-feature` + "review" | 5 expert agents evaluate the spec in parallel; the main thread verifies their claims against code, synthesizes the verdict itself, and pauses once to put genuine forks (contradictions, cross-spec scope moves, rethink verdicts) to you with a recommendation. Then it writes immutable `reviews/<date>.md`, applies findings to the spec + ledger, and commits as one `[review]` commit |
| **Update** | `/spec my-feature` + "update" | Checks off sub-items inside phase entries, captures durable learnings as ledger entries, updates the code map |
| **Status** | `/spec my-feature status` | Print a 4-column phase snapshot — Phase, Status (`✅ done` / `🟡 WIP (x/y)` / `🟢 active` / `⬜ pending`), Delivers, Work — without the resume briefing. `active` is reserved for the first unchecked phase; later unchecked phases are `pending`. `Work` falls back to `N/A` if the phase has no implementation guidance. Format is a markdown table — never cards or vertical lists. |
| **List** | `/spec list` | What can start next, across every spec: a board of open phases in lanes (focus, in flight, ready, blocked, needs you), read from `origin/<default>` plus every worktree's unmerged spec docs, so it is the same from any worktree and shows what is being worked on where. The FOCUS lane, shown when specs carry `focus:`, puts the team's shipping specs first: progress, what is happening now, and who is on each: this repo's sessions on this machine, a teammate's claims from theirs, and open linked PRs by author. "My focus" or "what's Taras on" filters it to one person. Needs you also lists a session idle for 2+ days that still holds a claim, naming the tab to switch to. Ready work is ranked by focus position, then overdue, priority, due date, how many phases it unblocks, and recency. `/spec list ready` (or `focus`, `blocked`, `needs you`) shows one lane in full. `/spec list table`, a filter (`/spec list competitions`) or `all` prints the table of open specs and cards. Both are available as JSON for other agents and skills. |
| **Card** | `/spec card organizer accounts for the directory` | Saves the request as a card on the board, or in a file when the board is off. `/spec idea` and “jot this down” work too. Cards without a priority, deadline, promise, assignee or spec link wait in **Not ranked** until work starts. Search includes them. `/spec prep <card-id>` uses the original request. |
| **Handoff** | `/spec my-feature` + "handoff" | Reflects on the session and redirects findings: durable learnings → ledger, pending state → the phase's `in-flight/phase-<id>.md`. Commits and signals. |
| **Resume** | `/spec my-feature` | Two-stage. Stage A: prints the status table, reads the spec's `in-flight/` notes if present, suggests the next chunk, halts. Stage B (only on confirmation): loads stable references + the active phase entry + filtered ledger + scoped code-map, then hands off to **execute** mode. |
| **Execute** | `/spec execute my-feature` (or entered automatically from Resume Stage B) | Inner work loop. Invoked directly it skips Stage A's halt — picks the next unchecked chunk (or the one you name: `/spec execute my-feature phase 3a`), loads Stage B context itself, then starts working. Decompose the chunk into testable units, run red→green→commit per unit, update the phase entry's sub-checkboxes, add ledger entries for durable learnings, and trigger `/spec handoff` at a clean boundary once the stopping rule fires — three chunks done, the conversation compacted, or the next chunk belongs to another phase. |
| **Babysit** | Answer "Babysit it" when a PR is ready (you never type it) | At the PR gate the agent asks one question: babysit it to merged, open a draft, or merge now. On babysit the session hands off, then opens a dedicated tab in the PR's tree that waits on CI in the background, re-runs infrastructure failures only, fixes failing tests, resolves conflicts with main, merges on green pinned to the head, and tells you once: merged, or what it needs. The board shows the PR as `babysitting` and doesn't ask you to merge it. A fourth answer, *Hold for review*, gets it green, labels it `hold-for-review` with a *How to review* section, and stops. |
| **Oversee crew** | `/spec oversee-crew` in the main checkout | The session becomes an overseer that writes no code. It keeps a set number of background workers (`claude --bg`) busy on the board's ready phases, checks each handoff (clean, pushed, handed off, claim released) before closing the worker, sends each finished PR group to a background babysitter in its spec's ship mode (auto or hold-for-review), and comes to you only with one batch of questions, reviews and approvals. Deploys are babysat only for infra PRs (`deploy:` in settings). "Time to pause" hands every worker off cleanly; after compaction, or when you ask for a fresh chat, it moves the crew to a new chat by itself. `/spec oversee-crew <spec>` runs one spec end to end instead: it lays out the build order, groups phases into lanes it runs side by side on one spec branch `feat/<spec>`, and ships them as one final PR in the spec's ship mode (held for your review when none is set) without stopping to ask; several run at once, one per spec. |

No arguments required for the feature name — the `/spec` skill infers it from conversation context. **Sub-commands** (`prep`, `create`, `resume`, `execute`, `review`, `update`, `handoff`, `status`, `list`, `card`, `idea`, `babysit`, `oversee-crew`) can lead or trail the feature name: `/spec resume my-feature`, `/spec my-feature resume`, or `/spec resume` (alone, with the feature inferred from context) all work. Typing `/spec` also lists each sub-command as its own entry (`spec-prep`, `spec-execute`, …) with a description; those entries only route to `/spec`, and Claude never loads them on its own.

**Work without code.** A phase is code by default. Give it another kind (`work: setup`, `check`, `ask` or `design`, with `code: false`) when the spec's value depends on work outside the repo: recording an interview, publishing a page, sending emails. A crew runs setup and checks in the background, each on a branch of its own from which only spec documents reach main. Such a phase skips recon, preflight and TDD, stays out of the PR split, and ticks each item with its evidence (a link, date or file). One spec can mix both: record → build the page → publish, joined by `needs` edges. Checking our own work (QA, verification, opening the PR) is still never a phase; it lives in `pr-opening.md`, and the doctor warns about phases named like one. The exception is a check only the release makes possible, such as reading the deployed service: it is a follow-up `check` with `needs-merged` or `needs-deployed`, so the PR never waits for a check that waits for the PR. For a named crew, the overseer looks for such dead ends before the start and whenever the plan changes, and repairs the plan itself.

**Project playbooks.** The plugin stays development-first and knows nothing about marketing, ops or any other domain. A project teaches it its own kinds of work: a file in `docs/specs/_playbook/` with `match: { domain: [growth] }` in its frontmatter holds the rules for specs with that domain (phase shapes, what "done" means, which skill to load). Resume and execute inject matching playbooks automatically; a phase can also name one with `playbook:`. Keep them short and point to a skill for depth.

**Priority and due dates** are optional on every spec (`priority: p1 | p2 | p3`, `due: YYYY-MM-DD` in `CLAUDE.md`) and every phase (`due:`). The list view sorts by them, the status table shows a phase's due day, and the doctor warns when a date passes on unfinished work. There is no owner field by default; add `owner:` only when one named person must do the work.

### Why prep first

A spec is only as good as the facts under it. Writing `technical.md` and phase plans straight from a customer ask bakes in assumptions — the wrong gate, a reinvented mechanism, an unseen blast radius. Prep front-loads the grounding: a frozen ≤30-line business brief becomes the contract, then read-only Explore agents fan out in adaptive waves — each wave aimed by the last one's findings at whatever's still unknown — until the codebase ground truth is *locked* into `research/` — across two lenses: **implementation** (where the change lives, what to reuse, blast radius) and **craft** (naming, test fixtures, extraction-for-reuse), so the result reads like the codebase wrote it. Only then does `/spec create` write the spec, citing verified `file:line` facts instead of guesses. The single human checkpoint sits where it matters most: right after the brief, before any token is spent on recon.

### Why two-stage resume

A non-trivial spec carries hundreds of KB across `design.md`, `technical.md`, ledger entries, and per-phase plans. Loading all of it on every `/spec resume` burns 100K+ tokens before any work starts.

Stage A reads only `progress.md` and per-phase Goal/Implementation lines — same materials as `/spec status`. The user sees the full picture (table + suggested next chunk) and decides what to work on. Stage A renders bullets, not paragraphs — every line earns its place, and there's no magic-word CTA: any natural confirmation ("yep", "go ahead", "do this phase") triggers Stage B. Stage B then loads the focused subset relevant to that decision and hands off to **execute** mode, which runs the per-unit TDD loop and ends the session cleanly via `/spec handoff` on signals it can observe — chunks completed, compaction, a phase change — rather than a token count it can't measure.

## The review panel

When you trigger a review, 5 agents launch in parallel:

| Agent | Central question | What it catches |
|-------|-----------------|----------------|
| **principal-engineer** | Is this fundamentally right? | Wrong-layer fixes, premature abstractions, tech debt traps |
| **integration-architect** | How does this fit? | Boundary violations, data flow breaks, blast radius |
| **adversarial-tester** | What will break? | Edge cases, lifecycle state leaks, concurrency, null guards |
| **code-quality-reviewer** | How does this affect code quality? | God objects, duplicated logic, testability gaps |
| **prior-art-reviewer** | Does the system already do this? | Reinvented wheels, grandfathered decisions, hand-built defenses an existing mechanism makes structurally unnecessary, misplaced ownership |

After all 5 return, **the main thread synthesizes — no synthesizer agent.** It verifies load-bearing claims against the real code, deduplicates, classifies signal (consensus / unique-insight / contradiction / superseded), and weighs severity on consequence. Mechanism-level forks it resolves itself and states; genuine forks — reviewers contradicting on a design decision, scope moving between specs, a "the approach is wrong" verdict — it puts to you in one message with a recommendation, and waits.

With the forks answered, the review finishes itself: spec corrections are applied directly, cross-phase learnings become ledger entries, every answered fork becomes a `decision` entry, and everything lands in a single `[review] <spec-name>: <slug>` commit. The run ends with a compact report — what was found, what was applied, what you decided, what it decided for you.

Why no synthesizer agent: a hand-off compresses forty findings into an output budget and hides the reasoning in a context you can't inspect. The thread that will apply the edits should be the one that did the weighing.

## Standalone agents

| Agent | Role | When to use |
|-------|------|-------------|
| **deep-research-analyst** | Comprehensive research | Before creating a spec — gathers info from multiple sources |
| **debugger** | Root-cause diagnosis | During implementation — traces to the originating defect, never modifies code |

## Included skills

| Skill | Used by | Purpose |
|-------|---------|---------|
| **spec** | You (via `/spec`) | The core spec lifecycle — prep, create, review, update, status, resume, execute, handoff |
| **code-quality-review** | code-quality-reviewer agent | Deep quality review framework |
| **[explore-waves](skills/explore-waves/SKILL.md)** | Agents investigating a codebase, prep and code execution, or you via `/spec-driven:explore-waves` in Claude Code or `$spec-driven:explore-waves` in Codex | Read-only explorers work in parallel. The parent uses each wave’s findings to guide the next. Prep can use one wave to clarify the ask. Execution checks what to change, what to reuse and what might block testing. |
| **phase-preflight** | You (via `/spec-driven:phase-preflight`) and `execute` mode (*Preflight the plan*, a mandatory gate before decomposition) | Pre-implementation review of a planned chunk against house idioms + named canon, every finding anchored to `file:line` |
| **persona-council** | You (via `/spec-driven:persona-council`) and `execute` mode (*Then the persona council*, right after preflight on every chunk) | 3-5 reviewer personas judge one question in parallel, then one synthesis. Mode `code` picks experts for the plan's scope and always covers maintainability, layers, smells, clean architecture and clean code; `rank` and `design` serve pricing, offers and other non-code calls |
| **proof-showcase** | You (via `/spec-driven:proof-showcase`, or "show me it works") | Runs a change in the real app, screenshots each step, checks what the server received and publishes one page with a verdict per claim. Needs a browser tool. Without one it says so and marks what is on screen as not proven |
| **widen-then-cut** | You (via `/spec-driven:widen-then-cut`, or "think wider") | Before a fix, feature or redesign: names the real change and how far it reaches, then cuts the plan back to the smallest thing that does the job. The full loop uses `persona-council` |
| **find-the-rot** | You (via `/spec-driven:find-the-rot`, or "where does the rot come from") | Finds the design problem under a symptom: traces one real case through every layer, names the sick layer and the missing rule, and says how big the fix should be. Reads and measures only |
| **structural-principles** | code-quality-reviewer agent | Mechanism vs business logic classification, size gates |

The `spec` skill ships an `engineering-principles` reference (`skills/spec/principles.md`) that **execute** mode loads at the start of every chunk. 18 rules covering self-documenting code, hard size caps (function < 50 lines, file < 250 lines), extract-on-second-use with mandatory unit tests, frontend layered separation (with backend deferring to project-specific rules), and the rest of the engineering hygiene the workflow enforces.

## Install

### Claude Code

```bash
/plugin marketplace add anton-haskevych/spec-driven
/plugin install spec-driven
```

### Codex

Install or update `spec-driven` from `anton-haskevych/spec-driven` through Codex’s plugin manager. Use [Bun](https://bun.com) and the configured local Codex daemon with its default home. Start at the Git checkout root. The agent runs the same commands as in Claude Code.

- **To plan in your project**, use `prep my-feature` with the spec skill or give `my-feature` to the prep alias. Correct or approve the brief, then continue into design and creation in the same conversation. Use `card <your words>` to capture work or `create my-feature` to start directly. A new project with an origin uses its own board and publishes spec docs on its default branch. Existing file plans and project settings keep their behavior.
- **To run a joined spec**, open the main checkout and give the spec skill `oversee-crew my-feature`. The overseer uses `feat/my-feature` and one worktree per lane. Phases in the same lane reuse its worktree. Independent lanes can run concurrently. The final PR follows the project’s shipping policy and defaults to holding for review. A group marked to ship independently has its own PR.
- **To ship what is finished before the spec is done**, ask the overseer for a PR with the work so far, also while workers run. That one request is enough. Workers finish and hand over, one PR opens with the completed phases, and no new code starts on that spec until it merged. Then the remaining phases continue on a fresh branch. A half-finished phase stays out unless part of it is already on the shared branch. That one is finished first. Update the plugin in Codex and Claude Code before the first such PR, because it closes the spec to older versions.
- **To build a phase in Claude's cloud**, tell the overseer, for example "run 9.2 in the cloud". It takes none of the six places and works while your computer sleeps. Its commits come home with the crew's next look, and the board marks it with ☁. Nothing goes there unless you ask. The project says first that a machine there can build it: `cloud.ready` in its settings names a file that has to exist. The first such start on a computer stops open sessions with an older plugin until they restart.
- **When a crew waits**, the overseer can report how many of the six places are busy, the crew’s queue position or offer, last progress and the next checks. Readiness accounts for earlier turns. Crews share compatible monitoring reads and verify each launch separately. A missing status sample never frees a place.
- **In your usual checkout**, ask “Use the spec skill to show status for my-feature.” A status read cannot claim work or change shared records.
- **To see what needs attention**, ask what is open. The agent lists the board with what waits for you.
- **To check unsent changes**, ask what isn’t sent yet. This works offline.
- **To see who edited the plan**, request status for a named spec on the live board. After a task edit, “Last plan change” identifies the recorded editor, host and session even if the editor has left. Active sessions appear separately. The line is omitted for pending or offline views and when the latest change cannot be verified in the last 32 board commits.
- **Before switching tools**, ask “Check the spec-driven installations in Claude and Codex.” The agent compares the installed versions and package contents with the copy it is running. This check leaves the board and your settings alone.
- **To check what others can see**, ask “Show the published status of my-feature.” The agent checks origin and the live board where enabled, then identifies the branch and commit behind the table. Local edits are excluded. A pending board change or an unverifiable remote can prevent a current answer.
- **To continue a spec**, use `resume my-feature` in your project. Choose the suggested phase or name another. Use `execute my-feature` to start directly. This works without a running Codex daemon.

Use `review my-feature` in an independent Codex conversation. Use `update my-feature` to record progress and `handoff my-feature` to leave the next session a note. See [the Codex entry](skills/spec/native-entry.md) for what differs from Claude Code.

**After an update**, if a helper path disappears, stop and open a fresh session in the same checkout so the agent can verify the installed copy. Leave an uncertain handoff as it is. Hooks may need review again. If they are missing, untrusted or silent, the agent still recalls lessons and validates edits explicitly. No trust change is required.

**Version and recovery limits.** Release 2.89.0 added the local board summary. On that version an unrelated frozen plan can prevent a named local status request from returning a table. Preserve the frozen plan and any queued changes. A failed read leaves status unknown. The [workflow inventory](docs/specs/codex-runtime-support/workflow-parity.md#private-caller-evidence) separates private checks from installed support. Two copies with the same version can contain different files.

## Teammates

A teammate, or a customer's team, needs nothing sent to them:

- **Install** [Bun](https://bun.com) and this plugin. Nothing else.
- **Shared rules arrive with `git pull`.** `docs/specs/_playbook/settings.md` holds the project's loop rules (where spec docs land, draft PRs, merge method, the setup gate for a fresh tree), and `gates.md` holds the checks.
- **Personal settings are detected.** On their first `/spec execute`, the tree root is detected from where their worktrees already are (`~/claude-worktrees/<repo>` if they have none) and saved in `<git-common-dir>/spec-driven/local.md`. That file lives inside `.git`: per clone and per device, never committed. Claude prints one `Trees:` line saying what it picked. To change it, they ask ("put my trees in X") and Claude rewrites the file.
- **Two people never start the same phase.** Claims are mirrored on origin, so a phase claimed on one machine is refused on another.
- **The WorktreeCreate hook is optional.** Spec-driven creates trees itself; the hook only affects plain `claude -w`.

## Session lifecycle and tools

One fresh session per chunk: `/spec resume <name>` (or `execute`) → work → `/spec handoff` → end the session. The `/spec` invocation ties the session to the spec; nothing is inferred from branches or worktrees.

The skill ships small Bun scripts in `skills/spec/tools/` that Claude and hooks call. You never run them. They need [Bun](https://bun.com) on `PATH`; without it every step falls back to reading files.

- **Spec-file check:** a PostToolUse hook declared in the skill's frontmatter. It registers only once `/spec` is invoked. After a write to a spec's `CLAUDE.md` or a ledger entry, it sends broken frontmatter back to Claude, for example a `status` the project's `.claude/taxonomy.md` doesn't allow.
- **Unsaved spec docs:** hooks that run in every session, `/spec` or not (`hooks/hooks.json`). A recorder notes each spec doc the session writes with Write, Edit, MultiEdit or NotebookEdit. A Stop hook stays silent, and runs no git, until the session has written one. Then it checks only those files. If any is uncommitted, or in commits no remote has, it asks Claude once per set of files to commit and push them. Files written through Bash aren't recorded; `/spec` modes run `close-check` anyway.
- **Closing:** a handoff ends with `spec.ts finish <spec>`. It sends what isn't sent, gives the phase back only when nothing is left, ends the session and removes finished folders. One that was interrupted is simply run again.
- **Close sentence:** every mode that wrote something ends its report with one sentence, from `finish` or, while the session goes on, from `spec.ts close-check <spec>`: everything is on main, it is on the remote in a PR, it is on a pushed branch whose PR opens later, or `Not yet:` and the one thing still open. It judges this spec and this session's writes, never the whole tree; another spec's dirty docs show as one `Also here:` line.
- **Docs conflicts resolved, not left behind:** when `publish-docs` or the main folder refuses because main changed the same lines, `spec.ts resolve-docs <spec>` opens a throwaway tree at origin's tip with the docs side merged in; Claude resolves the files there and `resolve-docs --push` lease-pushes to main (up to 3 rounds). Main's code is never merged into the branch.
- **News:** a session that works on a spec is told after its next step, with your next prompt or when you reopen it what others did to that spec and to the specs it waits for. In a session that follows no spec these hooks end at once and say nothing.
- **Context budget:** a hook inside `/spec` sessions reads the context size from the transcript; at 500K tokens it says once to finish the unit and hand off, and from 700K it repeats every 8th step. A crew's overseer is told at 650K (or 32K before the end of a smaller window) to move the crew to a fresh chat instead. That chat opens in a tab, its workers keep running, and what you type in the old one still reaches it.
- **Context pack:** when `/spec resume|status|execute <name>` loads, the skill injects a `<spec-pack>`. It holds the rendered status table, the next chunk, and for execute the picked phase entry, the phase-scoped ledger rows and matching code-map rows. Sessions start working instead of reading 10+ files.
- **Project ledger:** `docs/specs/_ledger/` holds codebase lessons that any spec can hit, with `paths:` globs and `seen-in:` specs. Before writing a general lesson, Claude checks for a similar one and records the spec on it instead of writing a duplicate; `spec.ts lessons add` then does the bookkeeping (timestamp, `seen-in`, the spec's pointer row) in one validated write. A PreToolUse hook, also scoped to `/spec` sessions, adds matching lessons as context before Claude edits a file those globs cover. Each lesson is shown once per session, at most 3 per edit.
- **Spec graph:** specs declare `part-of`, `needs`, `supersedes` or `related` in their `CLAUDE.md` frontmatter, down to phase level (`spec#4-5`). Only the dependent spec writes the link; children, needed-by and superseded-by are computed. Prep's overlap check finds neighbors through shared code-map files. Packs show what blocks the spec, review loads the neighbors' ledgers, and the doctor flags dangling references, cycles, superseded phases still open, and undeclared overlaps.
- **Phase edges and ready set:** phase files declare `needs`, `needs-merged`, `needs-deployed`, `same-files-as` and `pr` in frontmatter. The next chunk comes from the ready set (every phase whose needs are met), not "first unchecked phase", so parallel phases show up as parallel. Specs without edges keep the linear order.
- **Guards:** a project lesson seen in 3+ specs with no `enforced-by:` becomes a graduation candidate. Create and review propose a guardrail phase for it, and once the guard lands, recall stops showing the lesson.
- **Playbook:** `docs/specs/_playbook/gates.md` holds named pre-PR check blocks that `pr-opening.md` references (`gate: landing`) instead of copying; `spec.ts gates --name <section>` expands any of them directly (settings use it for the per-commit, after-merge and bootstrap steps). `archetypes.md` catalogs recurring phase shapes (harness-first, guardrail-alone, expand-bake-contract, dark-launch-to-retire, cutover-and-runbook, design-lock, telemetry-first) with their edges and traps. Research files use fixed names.
- **Project settings:** `docs/specs/_playbook/settings.md` declares a project's loop rules once in frontmatter: where spec docs land (`docs: main | branch`), PR draft vs ready and merge method, the file that shows that a machine in Claude's cloud can build the project (`cloud.ready`), external checks, checks that must have passed (`checks.required`), infra signatures (`checks.infra-signatures`: plain text the project's tests print when a service they need is down, so a failed job holding one is re-run), and the `gates.md` sections to run after merging main and in a fresh worktree. `spec.ts settings` prints the resolved values; missing keys fall back to the plugin defaults (docs on the branch, draft PRs).
- **Spec-file writers:** `spec.ts phase tick` ticks a phase entry's item by prefix or `#N`, flips the `progress.md` box when the last one closes, and requires evidence for work without code. `spec.ts phase deployed` inserts the deployed marker where the reader looks. `spec.ts phase add|split` add phases and split them without renumbering: new ids are the next integer or a letter (`7a`), a split keeps the original id, and the refs that may need retargeting are listed. Both validate the whole change before writing, so boxes can't drift from their entries.
- **Board:** `spec.ts board [<lane>] [--json] [--local]` builds the board that `/spec list` prints. It fetches origin (10 s timeout; offline falls back to the last fetched ref and says so), archives the spec docs at that commit once into the git common dir, and reads them with the same loaders as every other tool, so a worktree branched days ago sees today's origin. It then scans every worktree (`git worktree list`, one ahead-behind call, a parallel spec-doc diff of the live ones, ~1 s for 64 worktrees): phases ticked or half-done there go in flight, a phase whose need is ticked in one worktree is ready there, and ready rows lose ★ when they share files with work in flight. Base alone decides what is done. `--json` is a versioned model for agents and later views.
- **PR commands:** `spec.ts pr status|open|wait|rerun|merge|log|hold` carry a PR from open to merged, for agents only. `pr status` answers "where is this PR?" in one call: merged, closed, conflicting, draft, red, cancelled, waiting, green or none (CI never ran, or a required check did not); every check by state, with external checks (e.g. Vercel) set apart as not blocking; the board reads the same verdict; for each failing Actions job, its log tail, the full log saved once, and whether it is infrastructure or fails on the default branch too. `pr wait` runs in background Bash and wakes the session once when the verdict settles; `pr merge` merges pinned to the green head and records the merge on main; `pr log` is the per-PR babysit timeline. `skills/spec/babysit.md` is the written procedure the babysit session follows.
- **Spin-off:** when a session working one spec finds it needs another, it doesn't prep that spec inline. It writes a `seed.md` (the user's words, decisions, recon already done, what the current spec needs from it) and `spec.ts launch prep <name>` opens a fresh Claude session for it in a new iTerm tab (tmux window, Terminal.app window, kitty split or window; elsewhere it prints the command). A phase can wait on the new spec with `needs: [<name>]` before that spec has phases.
- **Next sessions:** handoff, review and create end with up to 3 numbered ready rows from the board, plus what needs you (an unreviewed spec is one `review` row). Reply with row numbers ("1", "1 3") and Claude runs `spec.ts launch execute <spec> <phase>` for each: placement picks the tree and a new session opens there. `/spec execute` with no spec named uses this conversation's spec, then this tree's claim or changed files, and only then offers the top ready row.
- **Launch model and effort:** set `SPEC_LAUNCH_MODEL` and `SPEC_LAUNCH_EFFORT` (`low` to `max`) in the environment, a Claude Code `env` setting included, and every session `spec.ts launch` opens starts on them, background workers too; unset, a launched session starts on your own defaults. Orca takes the effort only with a model.
- **Push and publish:** handoff ends with the work on origin. `spec.ts push` pushes the branch to its own name (never a worktree branch's `origin/main` upstream). In `docs: main` projects, `spec.ts publish-docs` also lands the branch's committed spec docs on the default branch: a snapshot commit merged into main with `git merge-tree`, so ledger INDEX rows union and an edit someone made on main to the same lines refuses the publish instead of being overwritten. The snapshot is merged back, so later merges of main stay clean. One `Remote:` line reports it: `Remote: pushed feat/x (+3) · docs → main 1a2b3c4 · behind main 12`.
- **Focus:** say "X is a must", "move X to could" or "drop X from focus" and Claude runs `spec.ts focus`, which writes `focus: must | should | could` into X's `CLAUDE.md` straight on `origin/<default>` in one commit, so both machines see the same set. The FOCUS lane groups specs MUST / SHOULD / COULD and orders each band by overdue, due date, priority and name, so nobody keeps a total order by hand. It reads the set at origin, never the checkout. `owner:` in a spec's `CLAUDE.md` says whose it is.
- **Claims:** a session claims its phase before work starts, so two sessions never start the same one. A claim is taken on origin first, as a ref, and this computer keeps what origin confirmed, so a session on another machine is refused too. Handoff releases the claim; a claim whose session closed is taken over.
- **Trees:** execute starts each session in its spec PR group's worktree. `spec.ts trees place` finds the tree, or reuses the local branch, takes over the branch from origin, or cuts a new tree from a fresh `origin/<default>`. It copies the gitignored files `.worktreeinclude` lists and never puts a session in a tree another one is working in; a tab left open after its handoff doesn't count. `spec.ts trees prune` lists merged, pushed trees under the trees root that no session is open in, and they are removed in the background: by every handoff for its spec, and at most once an hour for all specs when a crew works or somebody opens a spec; a tree with edits or with ignored files that are nowhere else, one a program runs in, a fresh branch that never held work, a worktree another tool made outside the root (an Orca chat, a Codex task) and a folder git doesn't know as a worktree are never removed.
- **Doctor:** a drift check that runs at handoff. It compares frontmatter against the taxonomy, the ledger against its INDEX, `progress.md` boxes against phase entries, and checks for stale in-flight notes.

Development uses Bun 1.5.0. Run `bun install` once per worktree. Run `bun run verify` once per phase for project type checking, lint and focused tests. Reuse the result for handoff and PR opening when the candidate is unchanged. See the [project gates](docs/specs/_playbook/gates.md) for test selection and optional full checks, and [ROADMAP.md](ROADMAP.md) for the release history up to 2.104.0. Planned work is on the board (`/spec list`).

## Release

Set every Claude, Codex, and marketplace version declaration with one command:

```bash
bun scripts/version.ts --set <version>
```

CI runs the same command in check mode and rejects split-version releases.

## Spec file structure

Each spec lives in `docs/specs/<feature-name>/`. The layout separates **stable reference** (brief, design, technical), **thin index** (progress), **per-phase detail** (phases folder), **forward-propagating learnings** (ledger), and **ephemeral state** (in-flight):

```
docs/specs/<feature-name>/
├── CLAUDE.md               # metadata + relationship to code
├── product-brief.md        # business intent (≤30 lines, no code) — by prep
├── design.md               # stable reference — problem, decisions, UX
├── technical.md            # stable reference — contracts, architecture
├── progress.md             # thin index: phase list + checkboxes + pointers
├── pr-opening.md           # PR-readiness gate: spec state + pre-PR checks (not a phase)
├── code-map.md             # load-bearing files inventory
├── in-flight/             # ephemeral pending work, one file per phase (on-demand)
├── phases/                 # per-phase detail (see below)
│   ├── phase-1-<slug>.md   #   flat file — small phase
│   └── phase-8-<slug>/     #   folder — complex phase with supplementary files
│       ├── plan.md
│       └── ...
├── reviews/                # on-demand — dated YYYY-MM-DD-<slug>.md, immutable
├── research/               # on-demand, immutable — prep snapshots at the root,
│   └── phase-<N>/          #   per-chunk execute recon, preflight + council notes
└── ledger/                 # forward-propagating learnings
    ├── INDEX.md            # warm cache — one row per entry with [applies-to] tag
    └── <kind>-<slug>.md    # kinds: gotcha, principle, domain, decision, workaround, …
```

### The ledger model

The ledger holds small files, each one a durable learning that forward-propagates across phases. Entries are tagged with `applies-to:` scopes (`[general]`, `[phase 5+]`, `[phase 6, 7]`, `[general, load-bearing]`) and indexed in `ledger/INDEX.md` as the warm cache. When resuming work, the skill filters the index by the active phase's scope and opens only the relevant entries — so a new session never has to scan the whole ledger or read a bloated progress file.

### Per-phase shape

Every phase lives in its own entry inside `phases/`. Small phases are flat `.md` files. Complex phases are folders containing `plan.md` plus supplementary files (tier breakdowns, sub-plans, wireframes, fixture notes). A phase can start as a flat file and be promoted to a folder later, when it outgrows single-file scale. `progress.md` points at each phase with a direct path, so resume always knows where to go.

### Phases are code-only — verification lives in `pr-opening.md`

A phase is a unit of code that ships and leaves the tree functional and tested. Verification the branch can run, manual QA, and opening the PR are **not** phases — a "Phase 5 — Verification" is a smell. They live in **`pr-opening.md`**, a per-spec gate with two sections: a **Spec state** (<20 lines: phases done/left, branch, PR link, suggested PR split) kept current by execute/handoff, and **Pre-PR checks** — checkboxes scoped to the subprojects the spec touches (backend tests, frontend lint+compile, feature e2e, …), ticked before the *draft* PR opens, never straight to `main`. Sub-checkboxes inside a phase are each sized to one TDD commit (red → change → green → commit).

### Handoff redirects the brain dump

The handoff "brain dump" that reflects on a session — business decisions, problems encountered, reasoning behind approach changes — is not appended to `progress.md`. Instead it's **redirected**: durable learnings become ledger entries (`decision-*`, `gotcha-*`, `principle-*`, `domain-*`), and ephemeral "pick up from here" state goes to the phase's `in-flight/` file. Nothing gets lost; nothing bloats.

### Legacy specs

Specs created before this layout are detected by the absence of `ledger/INDEX.md` and handled by `skills/spec/legacy-layout.md` — a reference the agent loads only on detection. No migration; legacy content is never rewritten, and `update` can create a `ledger/` on request so old specs adopt the new model incrementally.

## Customization

### Project-specific overrides

Create `.claude/agents/<agent-name>.md` or `.claude/skills/spec/` in your project to override any agent or skill with a project-specific version. Project-level definitions (priority 3) automatically override plugin definitions (priority 5).

Example: your project's `.claude/agents/adversarial-tester.md` can include domain-specific entity states, lifecycle patterns, and common bug references.

### Taxonomy

The plugin ships with a generic taxonomy (status, scope, area, domain). To customize for your project, create `.claude/taxonomy.md` with your own controlled vocabulary — the spec skill will pick it up automatically.

### Priority order

```
Project (3) > User (4) > Plugin (5)
```

## License

Apache 2.0
