# Execute Mode

## Overview

Verify the target and authority in Stage B. Stop on a refusal or unresolved blocker. Keep the confirmed phase. A verified merge-back-only worker may recover edits, claim, merge back, run gates and hand off even with all tasks done. Start no implementation on that brief. For tasks without code, do only authorized work, refer human actions to the user or park them as a worker and record evidence for every tick.

For code work, verify checkout and claim ownership. Run recon, preflight and the code council in order, resolving forks as they arise. Start each behavior change with a failing test. Implement it, pass the required checks, commit and record progress. Hand off at the stopping rule. Workers leave PR decisions to the overseer.

## 0. Entry

Direct `/spec execute` confirms the requested work. Skip Stage A and run §0.1–§0.3. A verified worker first applies [its assignment limits](#crew-worker), including the completed-task exception for merge-back. Confirmed resume uses the same Stage B and enters §1 only for authorized work. Apply [workflow capabilities](capabilities.md) throughout.

### 0.1. Preconditions

Run SKILL.md → *Preconditions*. A prep-stage spec has nothing to execute — it routes to [prep.md](prep.md). A legacy spec loads context via `legacy-layout.md` → `execute` in §0.3.

### 0.2. Pick the chunk

Take the supplied execute pack to §0.3, including when it reports a stop. Never replace an explicit or confirmed target. Keep the chosen phase through claim, edit feedback and handoff. Choosing work grants no sync, takeover or publication rights. Without a pack on a host that permits manual loading, use the named phase or SKILL.md → *Next-chunk rule* for an automatic pick.

- **No spec named, and the pack says nothing in this tree points at one** (and the conversation names none) → run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board ready --for me --json --local` and take its top row: it holds only your specs and unowned ones. Focus specs rank first, so this is the team's focus work before anything else. Say so in one line under `Say if wrong:` (`<next> <spec> [<phase>] — <title>`), then follow [Changing modes in this chat](SKILL.md#changing-modes-in-this-chat) for that row. For execute, obtain the pack for its spec **without a phase hint**. Skip specs with no available design or code and continue at §0 for the first eligible pick. An automatic review row goes to the independent lead here unless you authored the plan. Without Bun, ask which spec instead.
- **No phase named** → take the first unclaimed ready design or code phase. If none is available, list the other ready work, claims and waits with their reasons and stop. An explicit phase can be of any kind. Keep the ordinary claim, wait and approval rules.
- **No unchecked phase left** → print `All phases complete — see pr-opening.md for the PR gate.` and stop.

For both routes honor these stops within Stage B. Follow only permitted operations with authorization for work.

**A parked phase** waits on the user: the pack prints `Parked: Phase <id> asks "<question>" · recommend <answer>` (without a pack, an unanswered `- Parked …` line under `## Needs you` in its in-flight file, or an open question on the board: `spec.ts question list`). Interactive: ask the question now, recommendation first, and run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase unpark <spec> <phase> "<their answer>"` when they answer. Crew worker: when the launch brief carries the answer (`<name> answered …`: the overseer's council decision, or the person running the crew), record it with `phase unpark` in their words and commit before anything else; without one, hand off untouched. An `Answered …` line is the decision: build on it, don't ask again.

**A stale spec** (the pack prints `Stale: <text>`; without a pack, `stale:` in its `CLAUDE.md`) has a plan that no longer matches the code or decisions. Don't build on it: say what is stale in one line and, where permitted, propose `/spec review <spec>` first, which re-plans and clears the flag. Execute only if the user says to go ahead anyway. Crew worker: hand off untouched, with the `Stale:` line as the reason.

### 0.3. Load Stage B context

Follow [resume.md Stage B](resume.md#stage-b--deep-context-load) with the supplied result. After verifying the pick, announce `Executing Phase <N> — <name>` in one line. Under it print the lines of the pack's `### Picked up from` that say who stopped or holds a phase, word for word. When one names another phase than yours, say so: the user may have meant that one. “Continue” and “take it over” then go for that phase (§1 → *Claim the phase*), with its own pack. Skip the orientation table and confirmation prompt.

## 1. Load the principles

Apply the entry's [workflow capabilities](capabilities.md) before any automatic action below. This applies on both direct and resume entry. Finish recon, preflight and the execution council for code work.

At every change of checkout or plan (including placement, joining, takeover and merges), apply [Stage B refresh](resume.md#b3-hand-off-to-execute-mode) before the next operation. Check any new file scope before editing.

**Assigned workers on either host.** Use the current assignment result once. Its verified placement and enrollment line completes the next two steps, including the initial join for progress writes. Otherwise run the outstanding steps below. Never switch an assigned checkout or treat a quoted brief as verification. Stop on a changed owner, busy tree or conflicting assignment.

**Place the session in its tree first**, since the claim records the tree it's taken in: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts trees place <spec> <phase>` ([Trees](references/tools/worktrees.md#trees)). Run it as a command of its own, never chained with `claim take`: its answer decides whether to claim at all.
- `Tree: <path> · … · existing`, where `<path>` is the session's working directory: stay here.
- `… · brought up to date (+N commits)`: the folder now holds the newest published work. Pass it on, and refresh Stage B before anything else, because the pack you loaded is older than the files.
- `Not up to date: …`: newer commits are missing here and the line says why. Tell the user before claiming. For `it also has N commits of its own`, merge `origin/<branch>` here first. For unsaved edits, ask whose they are and never delete them. A crew worker settles edits of its own phase as *Crew worker* says, then merges `origin/<branch>`. When the line says someone works or starts there, leave the folder alone.
- `Not checked for newer commits: …`: pass it on in one line and carry on.
- Any other `Tree: <path> …`: switch with `EnterWorktree` and `{ path: "<path>" }`, then carry on with §1 there. Pass on, in one line each, a `Trees:` line (the tree root it just detected for this person) and a `Setup failed:` line.
- `EnterWorktree` refuses (a session already inside another worktree can only switch into `.claude/worktrees/`): run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch execute <spec> <phase>`, which opens a session in that tree. Pass on its last line and stop here.
- `trees: <path> is busy, <reason>`: another session is working there: it holds a claim (`after <spec> <phase> (<session>)`), is mid-task, or sits idle with uncommitted changes. Never share a tree, and don't claim. Tell the user which session and why, and stop. A session left open after its handoff, idle in a clean tree, doesn't hold it, so the tab you launched from never blocks you.
- Any other `trees:` refusal (no origin, no default branch): work where the session is, and say so in one line.
- Without Bun, skip this step.

**[Join the board](references/tools/plans.md#join)**, before the claim, so every write this session makes lands where the others read: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts join <spec>` ([Plan changes](references/plan-changes.md)). A `join:` line that put the spec on the board: pass it on in one line. `already on the board` or `The board is off here`: nothing to say. Any other refusal: the spec stays in files this session; say so in one line. Without Bun, skip this step.

**Before claiming**, resolve project startup requirements in project order. Use the checks already supplied. Honor the launch's fresh tree and setup warnings. Check the project’s session-start rules, including any conditions in the gate prose. For a configured `gates.bootstrap` missing from the result, use `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts gates --name <name>` or the named section in `docs/specs/_playbook/gates.md` without Bun. Run applicable steps once. Stop on an unresolved prerequisite. Refresh affected inputs after a change.

**[Claim the phase](references/tools/worktrees.md#claims)**, so two sessions never start the same one: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim take <spec> <phase>`.
- A `claim:` line means this session holds it. `took over <spec> phase <id> from <holder> (closed)` took a claim its session left behind; say so in one line.
- `claim: their work is on <branch>` follows any take-over and any "continue": build on that branch (merge or check it out) instead of starting the phase over.
- `claim refused: Nothing was taken` or `Don't know yet`: origin didn't answer, so the phase isn't yours. Don't start. Run the take again in a moment, and stop with that line when it still doesn't answer.
- `claim refused:` for a **bound choice**, including assent to a suggestion, stops the attempt. Report the holder, location, age and any explicit takeover offer. Never repick.
- Only an **unbound automatic pick** that lost a claim may retry with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts context execute <spec>`. Stop if no different eligible phase is returned. For a replacement run Stage B with that pack and enter §1 for its own placement and claim.
- **"Continue"** ("continue the tags spec", "go on where Taras stopped", `execute <spec> continue`) is the user's word that the phase changes hands: run `claim take <spec> <phase> --continue`. It takes a claim of another computer and tells the other person. When they showed life in the last hour it refuses and says how. Then ask the user, and take it over only when they say so. "Continue" is no such word in a session that was just told that somebody else took its phase: there it means the conversation, so say who has the phase and ask.
- Run `claim take <spec> <phase> --take-over` only when the user says to take it over in this conversation. It takes any claim, including a live one or one from another machine, so it is never an automatic fix for a refusal.
- Without Bun, skip this step.

**A lane of a spec branch** (spec-branch mode: a crew brief's `Spec branch: feat/<spec>` line, or `spec.ts push` refusing with `<branch> is a lane of <spec>; use merge-back <spec> --push`) runs `spec.ts push` only for a commit with a Git LFS file. Its work reaches origin by itself, under the lane's own name, and leaves only through merge-back:
- Before coding, bring the spec branch and main in with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts merge-back <spec>`. For `already holds`, go on. After `Merged …`, refresh Stage B for the current phase, run each permitted `Gate:` it prints and commit any fixes. Resolve conflicts here, commit and run it again.
- Never create or push another branch, and never `pr open`: the final PR carries the lane. handoff.md §3 takes the others' work in at the end, and `finish` pushes with `merge-back <spec> --push`.

**Your work reaches origin by itself.** Commit after every unit (§6 step 5) and push nothing. When a turn ends, or a long one goes on for 5 minutes, commits go to the remote branch, and edits you didn't commit are copied to a ref of their own. Your folder and branch stay as they are.
- What can't go is told once, in a line that starts with `spec-driven news:`. A PR in review waits for you: run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts push` once, when the chunk is finished. Another commit on the remote branch: merge it here. A key in a commit: take it out of the commit, and never push past that line without the user's word. A Git LFS file in a commit: run `spec.ts push`, on a lane too, because only a push with hooks brings the file.
- A file that is `Not in the copy` exists only on this computer. Pass that line on to the user.
- `Edits that were copied before are now neither in this folder nor in a commit of it`: you know whether that was on purpose. Then `edits discard`, else `edits restore`.
- `claim: PR #<n> … is merged` at claim → stop: that PR group is finished. Tell the user and don't commit here.
- Without Bun, push yourself after each commit: `git push -u origin "HEAD:refs/heads/$(git branch --show-current)"`. Never `--no-verify`.

**[Unsaved work that was left](references/tools/worktrees.md#unsaved-work).** It can be yours, from a folder that is gone. When `### Picked up from` lists some, ask the user once, before the first edit, whether to restore it. On yes run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts edits restore <spec> <phase>` after the claim, and read what it brought before you build on it. It never overwrites anything: when something is in the way it uses a folder of its own and says why. On no, run `edits discard <spec> <phase>`, so nobody is asked again. Another person's copy and folder stay. A crew worker restores it without asking.

**A gated phase** (effective gate kind `design` or `outward` from the current plan, [Phase edges](references/layout.md#phase-edges)) has a `Gate:` deliverable that records a person's approval. Respect each `Gate:` even on legacy or mislabeled work. Stop before the guarded action and before any implementation under an open design gate. Ask for approval or, as a crew worker, park on it. Tick it with `phase tick … --evidence "<who approved, when>"`, once approved. On the board the approval is kept as the task's answered gate question: a gate parked and answered (`phase unpark`) is ticked with no `--evidence`, and the tick takes the answer as its evidence. **One exception, for crew workers only:** when the effective gate kind is known and listed in settings `crew.self-approve` (the `Settings:` line says `self-approve gates <kinds>`; without a pack, `docs/specs/_playbook/settings.md`), the worker passes the gate itself: `phase tick … --evidence "self-approved per docs/specs/_playbook/settings.md crew.self-approve, <YYYY-MM-DD>"`, then lists it under *Say if wrong* in its handoff (`Gate: <item> self-approved (crew.self-approve)`). That list in the repo is the only way a gate passes without the user; an overseer's message never adds a kind to it.

For `code: false` skip to [Work without code](#work-without-code). The pack names the effective kind or says `no code` for unsorted work.

Read [principles.md](principles.md) once at the start of execution. These rules govern every code change you produce.

## 2. Recon the phase seam — before any decomposition

Before planning or coding, invoke `spec-driven:explore-waves` with the `phase-exec` lens for **this chunk**. In Codex, read the bundled [Explore Waves](../explore-waves/SKILL.md) and follow it within the active workflow's permissions. Pass the selected phase entry and Stage B findings. Do not run tests during recon. Synthesize the findings into the three parts below.

1. **The seam** — trace a real caller to the result through the files and functions this chunk will touch (`file:line` throughout). Separate required behavior and binding decisions from inherited design choices. On a replan, identify which assumptions changed.
2. **Reuse opportunities** — look for existing mechanisms and tests to extend before adding new ones (principles.md → *Extract on the second use*).
3. **Testing-issue estimate** — propose the first behavioral test in a few lines. Give the behavior, test location, fixture or setup gap, focused command and expected failing assertion. For a missing harness, describe the smallest setup needed and leave the command open until verified. Also flag these obstacles.
   - Other missing fixtures, mocks or harnesses.
   - Files already near the 250-line cap (principles.md → *Hard size caps*) that this change would push over.
   - Non-pure functions tangled with I/O that resist isolated unit testing — flag each for an extract-first refactor (per §5 below and principles.md → *Pure functions wherever pure logic exists*).
   - Domain smells on the path: duplication, leaked abstractions, god-objects.

**Self-scaling.** One wave suffices when the seam is clear. Always include the testing estimate.

**Persist it.** Write the recon synthesis as an immutable note at `docs/specs/<name>/research/phase-<N>/YYYY-MM-DD-<chunk>-recon.md` (layout: [research naming](references/writing.md#reviews-and-research-semantics)). It survives compaction and feeds both the decomposition below and any downstream plan review.

## 3. Preflight the plan — the gate before decomposition

Run `spec-driven:phase-preflight` via the Skill tool now for **every code chunk**, however small. Ask preflight and then the council to independently challenge the test proposal against the code. Either can amend or reject it. Leave the recon note unchanged.

**Hand it:**

- the phase entry (the plan under review),
- the recon note from §2 — its seam replaces the phase file's `file:line`s as the source of truth for what to read, and its testing-issue estimate is consumed by preflight's seam/testability stage rather than redone,
- `principles.md` as the house rules (preflight ranks house idioms above named canon).

**Take back:** its `Findings that change the plan` and `Amendments`. Apply them *before* §4–§5: a finding that the phase file asserts something false means the code wins and the phase entry is corrected via `update`; an amendment to the design changes the decomposition you are about to write. Persisting the preflight note under `research/phase-<N>/` and writing ledger entries for durable learnings is the skill's own job — confirm it did so.

Then its *Defaults applied* and *Forks for you*. Apply each default as part of the plan and list it under `Say if wrong:` in the next report. A fork stops the chunk before §4: ask it, or as a crew worker park it (*Crew worker*).

**Then the persona council.** With preflight's amendments applied, run the `persona-council` skill via the Skill tool as `spec-driven:persona-council` with args `code <spec> phase <N> <chunk>` for every code chunk. Follow [code mode](../persona-council/references/code.md). Give reviewers fresh context with the outcome, constraints and source entry points. Each designs from the code first, then opens the phase, recon and preflight by path to challenge the amended plan. One reviewer owns architectural coherence across the whole use case.

**Take back:** reconcile the `-council-plan.md` decisions with the original replies, including single-reviewer objections. Apply each *Adopted* change to the working plan before §4. Carry the affected caller, owner or dependency into the relevant unit alongside the first test. Taste calls (a name, where a rule lives) go under `Say if wrong:`. Its *Forks for you* join preflight's: ask them, or as a crew worker park them in the phase's one question.

Every preflight decision carries a recommendation, so a recommendation alone never makes a fork a default.

Do not start §5 with an unapplied preflight or council amendment outstanding. Do not "note it for later".

## 4. State the chunk goal

In one sentence: what does this chunk deliver? Anchor everything below to this goal. If you cannot state the goal in one sentence, the chunk is too large — narrow it before starting.

## 5. Choose the behavior to test

Group related edits around one observable outcome. Find the test closest to the failure and extend it when possible. A refactor can rely on existing coverage. Keep the smallest test that would catch each distinct regression (principles.md §13).

When a unit changes a boundary, sketch the resulting call or signature in the working plan. Trace the affected imports and conditions through it. Can the old owner still make the decision you agreed to move? If so, correct the unit before coding. Check the same path in §6 even when the tests pass.

Put the accepted first test in the working plan for the affected unit. If review changes the behavior or rejects the proposal, write the replacement assertion here and adjust the fixture and command before TDD.

When setup dominates, separate decisions from I/O where that simplifies the code. Keep a real integration case for risks that only appear at the boundary. For a behavior-preserving refactor, establish green before editing and confirm it afterwards.

## 6. The per-unit cycle

For each behavior change (for a pure refactor, use the existing green checks):

1. **Red.** Write a test for the unit's invariant. For the unit selected in §5, start with the reviewed assertion. Run the focused command and verify that the intended test ran and failed because the behavior is missing or wrong. Setup errors, zero tests and unrelated failures do not count. Fix the obstacle and rerun before implementing.
2. **Implement.** Write the smallest change that satisfies the behavior and the agreed design. If new evidence overturns a decision, resolve the affected point under the same scope and approval rules and record why in the working plan.
3. **Green.** Run the unit test → green. Then run the project's per-commit gate: when settings name `gates.per-commit` (the pack's `Settings:` line says `each commit: gate <name>`), run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts gates --name <name>` and do its lines for the subprojects you touched. For a subproject the gate doesn't list, or with no such setting, run the tests your change affects (the affected slice). Never the full suite per commit. Once the gate passes, commit and move on. Add no wider runs, timings, repeated runs or comparisons with the default branch that neither the gate nor the phase names. If a test you didn't touch fails, rerun it alone once, then check only that test on the default branch. Report a failure that was already there and continue. Without Bun, read `gates.per-commit` in `docs/specs/_playbook/settings.md` and that section of `gates.md`.
4. **Refactor.** Check the changed path against the adopted decisions. Fix any mismatch in responsibilities, dependencies or names while the unit is in hand. Review the test diff too. Could the bug survive a green test? Would a harmless rewrite break it? Cut redundant cases and setup, then run the affected cases alone and together. Preserve distinct failures and project gates.
5. **Commit.** One logical change per commit. Commit message states the *why*, not just the *what*. Body explains anything non-obvious about the approach. It reaches origin by itself (§1).
6. **Update progress.** Tick the matching task with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase tick <spec> <phase> <task>`, naming it as the pack shows it: its id (`4.2`) on the board, where the tick also sends the commit; its text prefix or `#N` (the Nth open task; it keeps backticks out of the shell) in files. A deliverable that turned out different is reworded, dropped or added with `phase task` first ([Plan changes](references/plan-changes.md)). When it ticks the last open item it says `Phase N complete` (in files it also flips the `progress.md` box). Don't touch `pr-opening.md`: status and the board show phases done / left. Without Bun, edit the boxes by hand: the entry's sub-checkbox, and the `progress.md` box only when every sub-checkbox is ticked.
   Where managed progress is available, record the completed task during the active work turn. Use the held phase and current evidence. Do not ask for a second update decision. If publication is uncertain, keep the claim and follow [update §4](update.md#4-apply-progress-changes).

## 7. Capture durable learnings as you go

If, during a unit, you discover something durable — a non-obvious gotcha, a domain fact, a decision you had to make, a workaround for a constraint — write a [ledger entry](references/ledger.md) immediately. Use the narrowest correct `applies-to:` scope. Don't batch this; the learning is freshest now. A lesson about the codebase rather than this feature goes to the project ledger ([Project ledger write path](references/ledger.md#write-path)), so the next spec sees it too.

Skip if the finding is just "this was tedious" or "I found the file." Ledger is for forward-propagating knowledge, not session log.

## 8. Know when to stop — the stopping rule

Stop on signals you can actually see. At the **next clean boundary** (between units, after a green commit), end the session when any of these holds:

- **Three chunks** have completed in this session.
- **The context budget hook said so**: a line starting `spec-driven context:` (SKILL.md → *Session lifecycle*). At 500K finish the unit you're on; past 700K start no new unit, and if the current one is more than a few steps from green, put what's left in the hand-off note.
- **The conversation has been compacted** — a summary of earlier turns is present, or details you worked with earlier are no longer in view. This should not happen in the normal flow (SKILL.md → *Session lifecycle*: one fresh session per chunk). If it does, the window is full and working on from a summary is how drift starts.
- **The next chunk belongs to a different phase** than the Stage B context you loaded. A new phase deserves a fresh session with its own filtered ledger, not a stale one.
- **A crew worker parked the phase** (*Crew worker*). Commit what's green and hand off now; the next session of this phase starts from the answer.

Defaults — a project's `CLAUDE.md` may set a different chunk count. When a stop fires:

- Run `/spec handoff` to redirect any session reflection: durable items → ledger, ephemeral pending state → the phase's hand-off note (`phase note`). The full handoff flow is in `handoff.md`.
- Hand the work off cleanly. The next agent picks up from `resume.md` → *Stage A — Orientation* and sees exactly what was left.

A clean boundary means: tests are green, the working tree is committed, no half-wired code, no stale files.

## 9. End-of-chunk

When all units in the chunk are green and committed, and you believe the chunk is done:

1. Confirm the phase entry's sub-checkboxes reflect reality.
2. If durable learnings emerged, confirm they're in the ledger.
3. Brief the user: open with SKILL.md → *Reports*, then 2–3 sentences on what shipped, then any `Say if wrong:` line.

If the chunk completes a phase, run `update.md` → *Close the phase* — it captures the phase's learnings and commits without ending the session.

## 10. The PR gate (not a phase)

When the group's code phases are done follow the [PR gate](references/pr-gate.md) for checks, standing mode, displayed actions and launch after finish. A verified worker leaves the PR to the overseer.

## Crew worker

Only a verified assignment activates [worker rules](references/worker.md). Apply them before the ordinary steps. A merge-back-only assignment permits recovery, claim, merge-back, its gates and handoff only. Start no implementation or PR.

## Cloud worker

Only for a session whose first message begins with `You are a cloud worker`. Its rules, [cloud-worker.md](cloud-worker.md), stand in that message and are complete: they win over this whole file, *Crew worker* included. Nobody else follows them.

§2 to §7 are still the way to work, as far as the machine has the skills they name. These steps are different there:

| Step | A cloud worker |
|---|---|
| §1 place, join, claim, restore edits, merge-back | does none of it. The launch did. It works on the branch it was given and merges with Git |
| `phase tick`, `phase task`, boxes edited by hand | names the task in the commit that finishes it |
| `phase park`, a fork, an open `Gate:` item | asks in a commit of its own, pushes and ends its turn. Its brief says when the project passes the gate by itself |
| `gates`, `lessons recall` and every other `spec.ts` command | finds the answer in its brief |
| "Your work reaches origin by itself" | pushes after every commit |
| §8 and handoff.md | writes the hand-off into its last commit |
| §9 and §10, the PR and *Next sessions* | does none of it |

## Work without code

Follow the selected [work kind](references/layout.md#work-kinds). Skip recon, preflight, TDD and production commits.

| Kind | Evidence to record before calling it done |
|---|---|
| Design | Link the draft and record the agreement the plan requires. A draft alone cannot satisfy an approval. |
| Setup | Verify the account, data, switch or manual release. Record what changed and when. |
| Check | Look once, record the observation and say what to build next. |
| Ask | Record the answer or confirmation the message reached its recipient. |
| Legacy no code | Verify the listed deliverables. The phase still holds the spec open. |

For comparison, code is built when its tested changes are pushed and tasks ticked. On the board, call it merged only with merge evidence and live only with release evidence. Setup holds the spec open. An ask or a check nobody needs can remain after closure. Name it explicitly to finish it when the pack permits.

1. **Load what the spec points at.** The phase entry, plus any skill or playbook the spec's `CLAUDE.md` or the phase names for this kind of work. Follow its rules.
2. **Split the open items by who can do them.**
   - **Items you can do here** (draft the copy, write the brief, prepare the run of show, build a shareable page): do them, save the result where the project keeps it, and tick each with that file or link.
   - **Items a person must do** (record, meet, send, publish from their account): tell the user what each needs from them, in one short list. Tick an item only when they report it done, with the evidence they give.
3. **Tick with evidence.** For approvals follow *A gated phase* in §1, including answered questions. For ordinary tasks, `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase tick <spec> <phase> <task> --evidence "<link, date or file>"` records the task done with that evidence and refuses anything that isn't evidence. Without Bun, write that line by hand. The doctor warns about ticks with nothing after them.
4. **Found code work?** Use [update](update.md#new-work--add-or-split-a-phase) to separate it. Add a wait only for a required input.
5. The stopping rule (§8), end-of-chunk (§9) and handoff apply as for code phases.

## Notes

- The TDD loop is non-negotiable for production code paths. Pure scripts, throwaway prototypes, and configuration files are exempt — but most of what you'll write inside a spec is production code.
- "Test exists and passes" beats "test exists and is comprehensive." A focused test that asserts the right invariant outperforms 200 lines of edge-case ceremony around weak invariants.
- Don't write tests *for* the implementation. Write tests for the contract the unit must satisfy. The implementation should be free to change underneath.
- Per commit, the per-commit gate (or the affected slice) is the green bar; the full suite runs only where the project's PR gate or CI asks for it. Narrowing what runs never means skipping the green check: no commit without it.
