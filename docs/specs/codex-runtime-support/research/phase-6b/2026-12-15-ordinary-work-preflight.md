# Phase 6b · Review and continuation preflight

## Findings that change the plan

The goal is a fresh Codex session that can continue the correct work without the user reconstructing it. These are source findings at `f70d87a3`, not test results. See [recon](2026-12-15-ordinary-work-recon.md) and the [full phase](../../phases/phase-6b-review-and-continue.md). Paths start in `skills/spec/tools/`.

1. **A green alias check can hide a broken handoff.** `tests/ordinary-commands.ts:48–58` ticks the only open item, writes a note, releases and rereads it locally. `tests/packaged-entry-fixture.ts:36–41,50–61` fixes the working directory and returns one simulated session. The note need never leave that directory. Use a genuinely different reader and leave an identifiable next task. Exercise a file plan and a board plan through the normal entry.
2. **An interrupted handoff needs an actionable location.** `runtime/codex/ordinary-context.ts:35–49,79–94` can exclude edits when selecting cached main. `context/packs.ts:80–91` shows notes from one plan. Indicate where relevant pending work is, separately from the last shared state. Avoid treating an old copy, unrelated edit or unverified remote as a newer handoff.
3. **Remote uncertainty and an entirely local workflow are different.** `commands/claim.ts:185–197` removes local claims even on an offline result. `claims/remote-take.ts:61–73` returns that result both for a failed read and for an unconfirmed deletion. `../handoff.md:178–180` should retain an unresolved owner through recovery. Avoid blocking release solely because a PR is still open or the project has no origin.
4. **A review can have less information than an edit requires.** `../review.md:17–30,303–313` expects sync, phase reading and corrections. `runtime/codex/ordinary-context.ts:75–86` can refuse a newly published plan before sync in an older checkout. `runtime/codex/ordinary-work.ts:45–53` permits corrections but excludes the detailed phase read named in `../SKILL.md:181–183` from review. Use the current board tasks and IDs for reviewers. An intervening change to the same task must survive a stale correction. `plan/ops/task.ts:11–20` handles completed tasks and identical wording but has no input for the originally reviewed text.
5. **Question shortcuts need the same scope as direct phase operations.** `runtime/codex/ordinary-work.ts:52–58,100–106` checks different things for equivalent writes. `commands/question.ts:15–29` delegates to park and unpark or an ID answer. Check the actual target while preserving legitimate independent replies and existing version checks in `commands/question/answer.ts:15–26`.

## Clean Code against ordinary continuation

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Names and distinctions | Bites | Keep `MirrorRelease` offline distinct from a confirmed remote release and an absent remote (`claims/remote-take.ts:20–35`). |
| Small functions, arguments, query separation | Bites | Keep the local read in `ordinaryContext` free of sync and publication. Use a separate authorized sync for review (`runtime/codex/ordinary-work.ts:59`). |
| Comments | Inert | |
| Data and encapsulation | Bites | Reuse `TreeWork` for tree counts only (`workspaces/changes.ts:58–72`). |
| Errors and special cases | Bites | House rule `../principles.md:74–76` favors explicit outcomes over exceptions. Preserve refused versus offline at `claims/remote-take.ts:61–70`. |
| External boundaries | Bites | Keep actual Git in the publication case. Simulate only the lost response using the precedent at `tests/ordinary-planning.ts:94–109`. |
| TDD, isolation, simple design | Bites | Extend `tests/ordinary-commands.ts:48–58` with the receiver's expectation before changing the writer. Reuse the existing package fixture. |
| Classes | Inert | |

## Clean Architecture against ordinary continuation

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency direction and layers | Bites | Native dispatch supplies the session, shared commands coordinate, `close/verdict.ts:62–85` decides, and `RemotePort` supplies remote facts. No client dependency in policy. |
| Data across boundaries | Bites | Pass existing claim and workspace observations to decisions, never a daemon reply (`runtime/codex/ordinary-work.ts:92–98`). |
| Humble edges and policy | Bites | Use `commands/close-check.ts:26–39` for structured close evidence, never match its display sentence. |
| Cohesion and reuse | Bites | Keep question routing with `commands/question.ts:15–29` and one decision for equivalent phase writes. |
| Cycles, stability and abstractions | Bites | Keep `claims/remote-take.ts:6–12` independent of the command and host. No new provider. |
| Discoverability | Bites | Show the affected phase and worktree in the normal pickup result (`context/packs.ts:80–94`). |
| Tests at the edge | Bites | Require observable state through the existing packaged command at `tests/codex-packaged-entry.git.test.ts:23–35`. |

## SOLID against ordinary continuation

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP | Bites | The reviewer needs exact tasks. The worker needs authority. A read in `runtime/codex/ordinary-work.ts:45–53` should confer no claim. |
| OCP | Bites | A future question alias should inherit the same target checks as `commands/question.ts:15–29`. |
| LSP | Bites | The simulated origin must distinguish failure before sending from a lost reply after accepting the delete (`claims/remote-take.ts:6–12`). |
| ISP | Bites | `context/packs.ts:80–94` needs pickup facts, not the network-dependent close operation. |
| DIP | Bites | Keep the existing `RemotePort` and shared board operations in `plan/record-plan.ts:23–32`. |

## Domain rules against ordinary continuation

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Language | Bites | Distinguish a locally saved note, a published note and released ownership (`../handoff.md:19,157–180`). |
| Identity and values | Bites | Use the actual task ID and current phase. Tasks can move (`plan/ops/task.ts:8–18`). |
| Invariants and aggregate boundary | Bites | Recheck reviewed task content where `plan/ops/change.ts:34–48` replans at the current tip. Unrelated changes need not invalidate the review. |
| Cross-record consistency | Bites | Recover an uncertain release separately from publication. Keep the existing release evidence described in `../../ledger/gotcha-handoff-outbox.md` relative to this note. |
| Repositories and factories | Inert | |
| Domain services and policies | Bites | Keep the close rules in `close/verdict.ts:62–85`. Apply only relevant evidence to release. |
| Domain events | Inert | |
| Shared kernel and host translation | Bites | Reuse `commands/context.ts:136–148` for selection and preserve project override precedence in `runtime/codex/personas.ts:9–25`. |
| Wire contract | Inert | |
| Specifications and pure assertions | Bites | Assert the original owner and untouched task on a rejected edit, independent of the rendered message (`commands/question/answer.ts:15–26`). |

## Amendments

1. Start with the user returning after handoff. Reuse the ordinary packaged entry. Prove the next reader can distinguish an actual published note from an interrupted local one. Require a real remaining task, unchanged unrelated files and no repeated send.
2. Test an outage after a successful mirrored claim. `tests/claim-command.git.test.ts:233–239` instead starts offline. `tests/claims-remote-take.test.ts:95–99` checks the remote result alone. Exercise the shared release decision without adding a second Git suite. Maintain the local-only case.
3. Extend the plan produced in `tests/ordinary-planning.ts:111–139` through fresh review. Its current published status check does not demonstrate that a reviewer sees the tasks. Verify a project override, one correction, a conflicting change and one missing report. Keep the council before the five roles. Do not rebuild the panel runner.
4. Exercise one wrong-phase question and a valid reply through the same ordinary caller. Preserve legitimate answers by ID and parallel work on a different phase.

## Defaults applied

Focus on business-critical Codex use and fixes shared by both adapters. Skip live Claude Code calls per Anton. Record live interoperability as unverified. No new setup, routine prompts, production board changes, crew startup work or release process. Existing guidance on interrupted handoffs in `gotcha-handoff-outbox.md` and `gotcha-completed-handoff-recovery.md` still applies.

## Forks for you

The written phase still requires live transfer in both directions in its third deliverable. Recommend judging 6b by the above working Codex flows and retaining live transfer as a separate outstanding compatibility check. This is a proposed change to the completion criterion. The existing phase and dependency remain unchanged pending the scope discussion.
