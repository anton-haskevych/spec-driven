# Ship completed phases

## The outcome

Anton can say “Open a PR with what we’ve finished so far.” The overseer already running the spec handles preparation, review and the return to work. A worker can finish a feature without waiting for the release that would make its final production check possible.

Today the overseer waits for every integrating phase, the babysitter refuses any open one, and a direct opener can send the entire branch without establishing what it contains. The [five-phase replay](research/2026-12-20-wave-1-opening.md) reproduced all three behaviors. The [brief](product-brief.md) calls for one ordinary workflow, including for teams already partway through a spec.

## Release A | Prevent the wait

During creation and refinement, ask **what has to exist before this check can pass?** This is an authoring rule. The regular review panel stays the same.

| Example | Owner | Completion evidence |
|---|---|---|
| Implement a page, test it with Playwright and exercise a remote sandbox that can run the branch | Phase 11 | The changed behavior works on the candidate, with tests and the necessary checks |
| Check the combined change before opening, then run CI | Opener and babysitter | Evidence for the actual candidate, then current PR checks |
| Confirm the installed package contains the merged fix | 11a, with a merge prerequisite and an explicit release owner | Installed version, revision and result from the real operation |
| Verify a deployed service under its real role | 11a, with a deployment prerequisite | Verified deployment of 11 followed by the real caller result |
| Change live routing | A separately authorized operation | Its own scope, decision, result and recovery evidence |

Use a follow-up only when the release makes the check possible. A remote sandbox can be usable before merge. A local installation can depend on publication. Keep the original acceptance criteria and assign each to one owner. No empty phase for opening a PR, waiting or repeating tests.

### What the overseer does

1. Inspect the actual task wording, dependencies and proposed release groups before starting. Recheck on takeover or resume, on relevant changes and when a new handoff or blocker contradicts the plan. A short, sound sequence stays intact. No extra session or user question on the routine path.
2. Trace the first impossible wait through the release that must supply it, even when earlier work is ready. Distinguish a real cycle from an ordinary wait for a decision, a deployment or a free worker. For an ambiguous chain the overseer can ask a fresh read-only agent to inspect just that chain, without suggesting a verdict.
3. Fix a clear sequencing mistake in the same run. Preserve completed tasks and move the still-owed check, its prerequisites and any affected downstream waits together. If an assignment owns the work, coordinate a handoff first. If safety or intended scope is genuinely unclear, report the specific uncertainty. Unrelated work remains eligible.
4. Re-evaluate the proposed schedule before sending a worker. Confirm the producer can actually ship. A different phase number or PR group alone cannot break a wait if both still ship in one PR.

Example before correction

```text
11a needs the deployed reader from 11.
The release containing 11 is waiting for 11a.
```

Example after correction

```text
11 can finish with its browser checks. The release owner will verify
the deployed reader in 11a. The switch still waits for 11a.
```

Before release B exists, use an already supported independent release where valid. If the current layout cannot deliver the prerequisite, name that remaining obstacle and preserve the work. Never open an early PR as a workaround.

## Release B | One request, one PR

```text
Working ── explicit request ──> finish handoffs and check the branch
                                  │
             missing evidence <───┤
             or partial work      └──> one PR ──> CI ──> review if required
                     │                    ▲                 │
          report the exact blocker        └── fixes ────────┤
                                                            │
                                  merge verified on main <──┘
                                            │
                           record the phases that shipped
                                            │
                            restore the next destination
                                            │
                         resume eligible work or stay paused
```

| Situation | What Anton sees |
|---|---|
| Asked while phase 3 is being built | “I'll open one PR once phase 3 is handed off. Phases 1 and 2 are ready. If phase 3 is complete by then, it goes in too.” Nothing new starts. |
| 1 and 2 complete, 3–5 untouched | “Opening one PR for phases 1 and 2. Phases 3–5 will wait for the merge.” |
| Phase 3 has partial work, including an abandoned handoff | “No PR yet. Phase 3 has unfinished changes on the shared branch. Finishing 3.4 and 3.5 first, then the PR opens by itself.” If it waits for Anton, name the question. |
| Phase 3 is half built, but only in its own folder | “Opening one PR for phases 1 and 2. Phase 3 isn't finished, so it stays out. Its work is safe.” |
| Nothing new since the previous release | “Everything completed so far has already shipped.” |
| The request repeats or another overseer takes control | “PR #42 already covers phases 1 and 2. I’m tracking that PR.” |
| Checks failed, or changes requested | “PR #42 needs a fix: <what>. The PR's worker is on it. Later phases still wait.” |
| Green and held | “PR #42 passed checks and is waiting for review since 14:10. Later phases are still on hold.” |
| Someone tries to start phase 4 meanwhile | “Phase 4 waits for PR #42 (phases 1 and 2), in review since 14:10. It starts after the merge.” |
| GitHub doesn't answer | “GitHub hasn't answered since 14:10. I don't know yet whether the PR was created. I check again by myself.” |
| The overseer was closed during the review | Reopening it or taking over, also on another machine, continues with the same PR. A merge made meanwhile is picked up. |
| Closed without merging | “PR #42 was closed without merging. Nothing is lost, and none of it counts as shipped. Work is stopped until you say ‘reopen it’ or ‘carry on without it’.” |
| Merged with work left | “PR #42 merged phases 1 and 2. I’m getting the branch ready for the next phase.” Once confirmed, report “Phase 3 started.” If still waiting, name the pause or blocker. |

These examples describe observable results. Commands use structured facts to determine state. The user never has to supply a branch, token, phase list or recovery command.

Before opening, keep new work stopped for this spec while existing owners reach a verified handoff. Keep a blocked request visible until it opens or is cancelled, honor any explicit pause and let the overseer resolve the named work within existing authority. Work that was already running may finish and join, and Anton is told so at the start. Never start another phase for the release, except to finish a partial one that is already on the branch. After a possible send, reconcile first.

While the PR is open, only work needed for that PR can move it. New pushes for unrelated phases would restart CI. Review comments and genuine CI fixes stay with the assigned babysitter and require fresh evidence. A held review can outlive the worker. Check the PR even then. A closed PR, cancelled request, lost reply or controller transfer cannot grant merge or release authority.

On merge, attribute exactly the included work. Leave outstanding verification, deployment, publication, approvals and questions with their owners. Preserve earlier PRs even if a later phase reuses the same lane. Resume under the existing mandate, with the same limits and parallelism available. If the user paused or requested release only, preserve that decision. Finish only when the ordinary completion rules are satisfied.

## Decisions

| Choice | Alternative considered | Why |
|---|---|---|
| Overseer checks feasibility at preparation and on changes | Add a permanent specialist to standard reviews | The overseer knows the actual layout and current blockers. A fresh agent is useful selectively. |
| Keep branch-capable checks with implementation | Split all remote or browser tests into follow-ups | The environment alone says little about when a check can run. |
| Reuse protected plan revisions for repairs | Move individual checkboxes in sequence | A split can strand a pending approval or accidentally unblock a consumer. |
| Explicit request and a complete branch comparison | Automatically ship each finished lane or filter the PR description | The branch may contain unticked changes, and the user decides when to release. |
| The request is the hold, kept on the spec document until the next branch is ready | A separate hold on the PR document | Recording the merge and continuing both replace the PR document, and the hold is needed exactly between the two. |
| Every push onto the shared branch saves whose work it was | Save it when a worker is closed. Or read it from Git alone | It covers sessions a person started and the PR worker's fixes. Git can't tell whose an unticked commit is when a lane holds several phases. |
| A half-built lane stays out and never stops the next step | Wait until every lane is clean | Otherwise a good merge ends in a stuck spec. |
| One durable hold per requested release | One scheduling skip, or a general pause | The first expires. A general pause also blocks legitimate babysitting and recovery. |
| Phase membership saved with the PR | Treat the current lane as its history | The same lane can deliver different phases across several PRs. |
| Reuse continuation from verified main | Keep pushing the old branch or build against a second branch during CI | The original branch can disappear. A concurrent copy can miss fixes and confuse attribution. |

No automatic content release, production activation, extra review panel or work on later phases during an open integration PR. The [technical contract](technical.md) specifies failure recovery.
