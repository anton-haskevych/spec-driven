# Execute Mode

## Overview

Verify the target and authority in Stage B. Stop on a refusal or unresolved blocker. Keep the confirmed phase. A verified merge-back-only worker may recover edits, claim, merge back, run gates and hand off even with all tasks done. Start no implementation on that brief. For tasks without code, do only authorized work, refer human actions to the user or park them as a worker and record evidence for every tick.

For code work, verify checkout and claim ownership. Run recon, preflight and the code council in order, resolving forks as they arise. Start each behavior change with a failing test. Implement it, pass the required checks, commit and record progress. Hand off at the stopping rule. Workers leave PR decisions to the overseer.

## 0. Entry

Direct `/spec execute` confirms the requested work and skips Stage A. So does a confirmed resume. SKILL.md → *Preconditions* first: a prep-stage spec routes to [prep.md](prep.md), a legacy spec loads through [legacy-layout.md](legacy-layout.md).

### 0.2. Pick the chunk

Take the supplied pack, including when it reports a stop. Choosing work grants no sync, takeover or publication rights.

- **No spec named, and the pack says nothing in this tree points at one** (and the conversation names none) → run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board ready --for me --json --local` and take its top row. Say so in one line under `Say if wrong:` (`<next> <spec> [<phase>] — <title>`), then follow [Changing modes in this chat](SKILL.md#changing-modes-in-this-chat) for that row. For execute, obtain the pack for its spec **without a phase hint** and skip specs with no available design or code. An automatic review row goes to the independent lead here unless you authored the plan.
- **No design or code available** → list the other ready work, claims and waits with their reasons and stop.
- **No unchecked phase left** → print `All phases complete — see pr-opening.md for the PR gate.` and stop.
- **A parked phase** (`Parked: Phase <id> asks "<question>" · recommend <answer>`) waits on the user. Ask it now, recommendation first, and record their answer with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase unpark <spec> <phase> "<their answer>"`. A crew worker follows its own rules. An `Answered …` line is the decision: build on it, don't ask again.
- **A stale spec** (`Stale: <text>`): don't build on it. Say what is stale in one line and, where permitted, propose `/spec review <spec>` first, which re-plans and clears the flag. Go ahead only on the user's word. A crew worker hands off untouched with that line.

## 1. Load the principles

[Start the phase](references/start-phase.md) first: check, `trees place <spec> <phase>`, `join <spec>`, startup checks, `claim take <spec> <phase>`. A phase with no code then follows [Work without code](#work-without-code).

Read [principles.md](principles.md) once. These rules govern every code change you produce. The **working plan** below is your list of units for this chunk. Keep it in the conversation and its amendments in the notes of §2 and §3.

## 2. Recon the phase seam — before any decomposition

Invoke `spec-driven:explore-waves` with args `phase-exec lens for <spec> phase <N> <chunk>` ([Explore Waves](../explore-waves/SKILL.md)). Hand it the phase entry with its open tasks and what Stage B found. It only reads and runs no tests, and returns its synthesis to you. Turn that into three parts.

1. **The seam** — trace a real caller to the result through the files and functions this chunk will touch (`file:line` throughout). Separate required behavior and binding decisions from inherited design choices. On a replan, identify which assumptions changed.
2. **Reuse opportunities** — look for existing mechanisms and tests to extend before adding new ones (principles.md → *Extract on the second use*).
3. **Testing-issue estimate** — propose the first behavioral test: the behavior, test location, fixture or setup gap, focused command and expected failing assertion. For a missing harness, describe the smallest setup and leave the command open until verified. Flag other missing fixtures or harnesses, files that this change pushes over the 250-line cap, logic tangled with I/O that needs extracting first (§5), and smells on the path: duplication, leaked abstractions, god-objects.

One wave suffices when the seam is clear. Write the synthesis as an immutable note at `docs/specs/<name>/research/phase-<N>/YYYY-MM-DD-<chunk>-recon.md` (layout: [research naming](references/writing.md#reviews-and-research-semantics)). Preflight and the council read it.

## 3. Preflight the plan — the gate before decomposition

Invoke `spec-driven:phase-preflight` with args `<spec> phase <N> <chunk>` for **every code chunk**, however small ([Phase Preflight](../phase-preflight/SKILL.md)). Ask preflight and then the council to independently challenge the test proposal against the code. Either can amend or reject it. Leave the recon note unchanged.

**Hand it:**

- the phase entry (the plan under review),
- the path of the recon note from §2. Its seam replaces the phase file's `file:line`s as the source of truth, and its testing estimate is not redone,
- `principles.md` as the house rules (preflight ranks house idioms above named canon).

**Take back:** its `Findings that change the plan` and `Amendments`. Apply all of them to the working plan. Where the phase file says something false about the code, the code wins and `update` corrects the entry. Its *Defaults applied* are part of the plan and go under `Say if wrong:` in the next report. Hold its *Forks for you* until the council is done. Check that it saved its note under `research/phase-<N>/`, with the amendments in it, and its ledger entries.

**Then the persona council.** Invoke `spec-driven:persona-council` with args `code <spec> phase <N> <chunk>` for every code chunk and follow its [code mode](../persona-council/references/code.md). Hand it the outcome, binding decisions and constraints, the source entry points, and the paths of the phase entry, the recon note and the amended preflight note. Reviewers design from the code first and open those three second. One of them owns architectural coherence across the whole use case. A missing report is no verdict: run that seat again or name the gap.

**Take back:** reconcile its `-council-plan.md` with the original replies, including objections of a single reviewer. Apply each *Adopted* change to the working plan. Carry the affected caller, owner or dependency into the unit it belongs to, alongside the first test. Taste calls (a name, where a rule lives) go under `Say if wrong:`.

**Forks.** Put those of preflight and council into one question, each with its recommendation. A recommendation never makes a fork a default. A fork stops the chunk before §4: ask it, or park it as a crew worker.

Do not start §5 with an unapplied amendment.

**In Codex** read the three skills from this package and follow them here. Helpers only read, so you run preflight and write every note yourself. Convene the 3–5 council reviewers together, with the inherited model and permissions. When the harness is busy, wait or retry. If a reviewer can't be started at all, report that hold and stop. Never shrink the panel, review your own plan instead or delegate the implementation.

## 4. State the chunk goal

In one sentence: what does this chunk deliver? If one sentence can't say it, narrow the chunk first.

## 5. Choose the behavior to test

Group related edits around one observable outcome. Find the test closest to the failure and extend it when possible. A refactor can rely on existing coverage. Keep the smallest test that would catch each distinct regression (principles.md §13).

When a unit changes a boundary, sketch the resulting call or signature in the working plan. Trace the affected imports and conditions through it. If the old owner can still make the decision you agreed to move, correct the unit before coding. Check the same path in §6 even when the tests pass.

Put the accepted first test in the working plan. If review changed or rejected it, write the replacement assertion, fixture and command there before TDD.

When setup dominates, separate decisions from I/O. Keep a real integration case for risks that only appear at the boundary. A refactor starts and ends green.

## 6. The per-unit cycle

For each behavior change. A pure refactor uses the existing green checks. Pure scripts, throwaway prototypes and configuration files need no TDD. In Codex run `lessons recall <file…>` before the edits.

1. **Red.** Write a test for the unit's invariant. For the unit selected in §5, start with the reviewed assertion. Run the focused command and verify that the intended test ran and failed because the behavior is missing or wrong. Setup errors, zero tests and unrelated failures do not count. Fix the obstacle and rerun before implementing.
2. **Implement.** Write the smallest change that satisfies the behavior and the agreed design. If new evidence overturns a decision, resolve the affected point under the same scope and approval rules and record why in the working plan.
3. **Green.** Run the unit test → green. Then run the project's per-commit gate: when the pack's `Settings:` line says `each commit: gate <name>`, run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts gates --name <name>` and do its lines for the subprojects you touched. Without one, run the tests your change affects. Never the full suite per commit. Once it passes, commit and move on: no wider runs, timings, repeated runs or comparisons with the default branch that neither the gate nor the phase names. If a test you didn't touch fails, rerun it alone once, then only that test on the default branch. Report a failure that was already there and continue. Without Bun, read that gate in `docs/specs/_playbook/gates.md`.
4. **Refactor.** Check the changed path against the adopted decisions. Fix any mismatch in responsibilities, dependencies or names while the unit is in hand. Review the test diff too. Could the bug survive a green test? Would a harmless rewrite break it? Cut redundant cases and setup, then run the affected cases alone and together. Preserve distinct failures and project gates.
5. **Commit.** One logical change per commit. The message states the *why*. It reaches origin by itself.
6. **Update progress.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase tick <spec> <phase> <task>`, right after the commit and without asking. Name the task as the pack shows it: its id (`4.2`) on the board, where the tick also sends the commit, or its text prefix or `#N` (the Nth open task) in files. Reword, drop or add a deliverable that turned out different with `phase task` first ([Plan changes](references/plan-changes.md)). The last one says `Phase N complete`. Leave `pr-opening.md` alone. If publication is uncertain, keep the claim and follow [update §4](update.md#4-apply-progress-changes). Without Bun, tick the entry's box by hand, and the `progress.md` box once every one of them is ticked.

## 7. Capture durable learnings as you go

A non-obvious gotcha, a domain fact, a decision you had to make or a workaround becomes a [ledger entry](references/ledger.md) immediately, with the narrowest correct `applies-to:` scope. A lesson about the codebase goes to the [project ledger](references/ledger.md#write-path), so the next spec sees it too. Skip what was only tedious. The ledger is no session log.

## 8. Know when to stop — the stopping rule

At the **next clean boundary** (between units, tests green, everything committed, no half-wired code or stale files), end the session when any of these holds:

- **Three chunks** have completed in this session.
- **The context budget hook said so**: a line starting `spec-driven context:`. At 500K finish the unit you're on. Past 700K start no new unit, and if the current one is more than a few steps from green, put what's left in the hand-off note.
- **The conversation has been compacted**: a summary of earlier turns is present, or details are no longer in view. Working on from a summary is how drift starts.
- **The next chunk belongs to a different phase** than the Stage B context you loaded. It gets a fresh session.
- **A crew worker parked the phase** (*Crew worker*). Commit what's green and hand off now; the next session of this phase starts from the answer.

A project's `CLAUDE.md` may set a different chunk count. Then run `/spec handoff` ([handoff.md](handoff.md)). It puts durable items into the ledger and pending state into the phase's hand-off note, commits and gives the phase back.

## 9. End-of-chunk

When all units are green and committed:

1. Confirm that the phase entry's boxes reflect reality and durable learnings are in the ledger.
2. Brief the user, unless you hand off now, which reports once: open with SKILL.md → *Reports*, then 2–3 sentences on what shipped, then any `Say if wrong:` line.
3. If the chunk completes the phase, run [update](update.md) → *Close the phase*. It commits without ending the session.

## 10. The PR gate (not a phase)

When the group's code phases are done follow the [PR gate](references/pr-gate.md) for checks, standing mode, displayed actions and launch after finish. A verified worker leaves the PR to the overseer and ends with its handoff.

## Crew worker

Only a verified assignment activates [worker rules](references/worker.md). They win over this file. With only the [merge back](references/merge-back.md) or a [review's corrections](references/review-correction.md) to do, follow that page instead of §2 to §10.

## Cloud worker

Only for a session whose first message begins with `You are a cloud worker`. That message is complete and wins over this whole file. Of this file only the way to work in §2 to §7 holds there, never a command.

## Work without code

Follow [work without code](references/without-code.md) for the selected [work kind](references/phases.md#work-kinds).
