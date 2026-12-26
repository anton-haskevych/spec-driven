# How a session receives its instructions

## Existing paths

At 03be1efa, `skills/spec/SKILL.md` occupies 105,465 bytes. Its Tools section holds 39,036. Review, execution and oversight already have separate guides. Measure the selected path including unconditional reads, so moving prose into a file that everyone immediately opens earns no savings.

```text
Claude Code   main skill → spec.ts context - (stdin)
Codex         main skill → codex.ts → parseInvocation → runForSession
                                    ↘ crew overseer for oversight
                          ↓
              existing route and result
                          ↓
   completed report, refusal or raw command → keep current output
   unresolved route → resolve first
   workflow entry → selected guide's overview + existing context
                          ↓
              read detailed instructions as needed
```

The arrows describe behavior. Keep host-specific assembly at the boundary. The shared command table serves other callers which depend on its exact result.

## Three layers

1. **Main skill.** Keep hook declarations, host selection, parsing, authority and refusal rules, fallback, routing and a short index. Preserve the numbered menu and exact-reply rules. Separate reference text from rules that must apply before a tool is chosen.
2. **Mode guide.** Each of the twelve files named by `tools/context/request.ts` starts with its own short `## Overview` directly below the title. Write the role, first action, mandatory order, important branches and stopping evidence in one or two short paragraphs. Use plain prose without nested references in the overview. Keep full procedures below it or one named link away. An overview cannot authorize release, replace an approval or supersede an active refusal.
3. **On demand.** Reference links name the triggering condition and the operation. Resolve from the selected package. Open the relevant section before acting. Never import the entire reference collection into the entry. Package required files and cover moved links, anchors and embedded commands in existing checks.

## Coverage and transitions

| Mode | What must be apparent on entry | Detail loaded on demand |
|---|---|---|
| idea | Distinguish capture from a question. Use the right store. | Card change, legacy file or promotion |
| prep | Align, agree the brief, investigate, preserve findings, continue into create here. | Specific waves and spin-offs |
| create | Reuse prep, check for an existing plan, agree phases before writing, publish and offer independent review. | Board application, templates and publication recovery |
| review | Author launches once. Lead registers, runs council, verifies and resolves its changes before five specialists, synthesizes, applies, commits and reports publication. | Per-role prompts, plan edits, ledger and publication |
| resume | Orient and wait for confirmation when required. Context-only requests stop before changes. | Deep load for the confirmed target |
| execute | Check target, authority and stops. Honor limited briefs and task evidence first. For code run recon, preflight and code council before implementation and verification. | Worker rules, task path, PR gate, transition into handoff |
| update | Route evidence, knowledge and changes to the appropriate records. | Plan revision, ledger, code map |
| handoff | Run update, preserve pending work, reconcile, commit, finish and report. | Publication route and conflict recovery |
| babysit | Follow the assigned PR, respect hold and existing merge authority. | Failed checks, review feedback and merge recovery |
| oversee-crew | Read the crew briefing first. Identify new, incoming, continuing or superseded owner. Preserve scope, pauses and workers. | Startup, takeover, rotation, one-spec scope, PR event or requested cloud operations |
| status | Preserve requested source, warnings and exact report. Stop. | Legacy layout when applicable |
| list | Preserve scope, filters and local-only behavior. | Board views, backlog or requested page |

Use the latest displayed menu. A numbered Next sessions choice launches its row once. A PR reply selects the action actually shown at that number, including Draft when listed first. Preserve standing ship decisions by action name. A quoted menu or a reply to another question grants no launch or merge authority.

On a same-chat transition read the destination overview and continue at its relevant step. A confirmed resume reuses its pack, passes through Stage B and enters execute §1 once. Context-only stops before placement. Prep continues into create here. Handoff uses update without a second standalone report.

Apply the same rule to a bare name resolved by conversation, a prep-stage redirect and a top ready row. An author sends review to an independent lead. If a new job lacks its required taxonomy or validated bindings, enter the selected destination once with the original arguments before registration or delegation. This includes an independent critique reached through Routing. A broken reviewer override must refuse. That destination may do its ordinary freshness work. Reuse existing context wherever sufficient. Never repeat the source dispatch, claim or registration, or invoke a command just to get an overview.

For rotation, the outgoing owner keeps supervising until confirmed transfer and continues on failure. The incoming chat uses the live briefing, preserves scope, workers, instructions and pause, and starts only as directed. A late or superseded owner stops. Explicit crew handoff pauses and relinquishes ownership without launching a successor.

## Level 1 delivery contract

- Use a shared read-only helper in `skills/spec/tools/context/` with the active package directory and a recognized mode from `SUB_COMMANDS`. Use ordered Markdown events. The title must lead directly to the level-two Overview. Take only its one or two plain paragraphs up to the next heading of any level. Grouping by the last H2 in `core/markdown.ts` loses boundaries. Reject malformed openings in package checks. Include fenced, nested and repeated decoys. A short sentinel in tests should appear once before a large pack.
- **Codex.** `runtime/codex/entry.ts` already decorates bare requests. Keep the workflow and guide path, then add the overview before the pack, taxonomy and persona paths. Preserve role overrides and delegate mechanics. Keep workflow ordering in the guide. The launch message still assigns the correct role before the first tool call. `runtime/codex/invocation.ts` maps overseer requests directly to a briefing. Reuse that result exactly once.
- **Claude Code.** Use the existing main skill interpolation at `spec.ts context -`. Keep the quoted stdin path, multiline arguments, alias routing and hooks. Place the overview before bulk reference output, including taxonomy. Keep ordinary explicit context calls and all command consumers unchanged. Preserve manual routing to the same mode guide when Bun is unavailable.
- **No pack.** `commands/context.ts` intentionally returns an empty string for several modes including review. A known workflow can still receive its overview. An unresolved request gets routing help only. Do not dispatch a second time to get an overview. No new network work, synchronization, session registration or claim.
- **Selection.** Preserve a bare name's provisional resume pack and routing help until intent is resolved. Use the existing decision sites to signal internally when to decorate. Preserve public strings for other callers. Text, exit status and pack tags cannot distinguish a stop from an example. An ordinary list that still needs its guide differs from a finished local list. An explicit phase can resolve and still be paused or blocked. An unfinished babysit group can carry a normal pack with a stop.
- **Output boundaries.** Keep completed status/list responses, local and published reads, checks, JSON, command passthrough, worker startup refusals and writer protection unchanged. Never put actionable steps ahead of a stop. Failures in overview extraction must not hide an existing result. If overview text alone is unavailable, point to the full selected guide. Preserve existing package and permission refusals. Reject malformed or missing overviews in package tests.
- **No schema migration.** Keep command signatures, package pins, assignment identification, revision checks, permissions, board records and hub format. Add no role inferred solely from a launch title or quoted text.

## Evidence

### Phase 1 measurements

The main skill went from 105,465 to 69,875 bytes between 98b82565 and ac39e124. The Tools index links all 30 topics in seven files. The following counts charge the full UTF-8 size of each guide even when only one section is needed. They measure packaged instructions through the first action. Dynamic project data, pack output, delegate paths and package fingerprint I/O are excluded.

| Job and additional guides | Claude Code before | After | Codex before | After |
|---|---:|---:|---:|---:|
| Completed status, status.md on Claude only | 115,469 | 80,005 | 111,536 | 75,946 |
| Independent review through registration, review.md and sessions.md | 134,117 | 102,333 | 139,666 | 107,882 |
| Named execution through placement, execute.md, resume.md and worktrees.md | 160,442 | 131,198 | 164,043 | 134,799 |
| Local crew succession through briefing, oversee-crew.md and crew.md | 160,787 | 128,572 | 164,388 | 132,173 |

Both columns include SKILL.md and capabilities.md. Claude adds taxonomy.md. Codex adds native-entry.md and, for review, taxonomy.md. The references under references/tools/ count only after extraction. The author launching a review stops before registration. A completed status uses no tool reference. The lead needs only Sessions at registration. The other six files stay out of that path.

The Codex entry unit exercised local status and ordinary review. A direct check of withInstructions preserved the supplied status and returned the review path, taxonomy and delegate bindings without catalog text. Claude coverage comes from the interpolation tests and guide inspection. These measurements establish instruction size and routing only. A live launch and panel remain separate evidence.

During development a temporary nested guide with a broken anchor, missing script, quoted unknown command and invalid second phase action failed each corresponding check. Removing publication.md from a copy originally passed inspection. Candidate 2.108.3 rejects each missing reference. The focused selector covers an absent guide alone and alongside an edited test.

### Phase 2 measurements and evidence

Using the phase 1 accounting above, the candidate at `c16e5b9a` has a 70,691-byte main skill. The first action uses the same guide files as in A.

| Job | Claude Code bytes | Codex bytes |
| --- | ---: | ---: |
| Completed status | 80,821 | 77,431 |
| Review registration | 103,389 | 109,607 |
| Placement | 132,014 | 136,284 |
| Crew briefing | 129,581 | 133,851 |

**Delivery checks.** The old Codex opener failed both guided and unguided cases with “Launch no other review.” The updated launcher assigns one lead, the council and five specialists. The documented shell example produced one captured request with literal leading bullets, apostrophes, line breaks, `--quiet` and `$HOME` in the correct blocks. Claude coverage used the slash command, rejection of forwarding flags and a captured brief file. No live Claude session was launched.

**Continuity.** The host fixtures checked held and approved sitter launches, the original assignment header, held merge refusal, continuation, successful rotation with a pause, failed transfer with the original owner, late arrival and explicit ownerless handoff. An interrupted wait keeps its claim and clock. An authorized restart after §4 takes a new claim and clock without lifting the hold.

**Missing report model.** A separate read-only exercise supplied three council reports and four specialist reports including explicit clean verdicts. Prior art ended without output. The generated review excerpt credited four specialists. Both replies reported incomplete participation, retained the verified corrections and distinguished publication from the board offering execution. This modeled reporting only.

**Numbered handoff on Codex.** Both chats used `workflow-context-b.c2jkI1ph/candidate/skills/spec/SKILL.md` from a disposable source checkout of 2.108.4, with the same package fingerprint as the branch and its own hub. The shop had only a local folder origin. The create chat published `cart-discount` at `df2215a`. A fixture commit `b6a9c87` moved the checkout code into `pricing/` and extracted the subtotal. Replying only `1` to the actual menu launched one lead. Its first message carried “For review, please pay attention to empty carts.” separately from the author context. The record shows registration at `aa0c013`.

Four council reports came in with three helper slots. Before specialist launch, the lead verified and corrected paths and the TypeScript check, kept the shared subtotal helper and added repeated-call expectations of 80, 80 and 90 cents. All five distinct specialists read the revised phase and returned explicit sound verdicts. The immutable review credited principal engineering, integration, adversarial testing, code quality and prior art. The lead and observing author both reported four council and five specialist reports with no gaps.

**Publication.** The clean fixture HEAD and the bare origin's main both ended at `63cb7fd`. One review commit changed eight files under `docs/specs/cart-discount/`, including the review, decision ledger and phase guidance. Its single board task was unchanged. This run exercised a prose correction, not a board task revision. The lead read the spec metadata before registration, then registered before loading the plan and convening the panel. This observation covers the candidate, not an installed release.

### Phase 3 measurements and evidence

Using the same files and full-guide accounting as phase 1, candidate `d2be5d09` has a 71,325-byte main skill. These totals include the new openings. Automatic delivery belongs to phase 5.

| Job | Claude Code bytes | Codex bytes |
| --- | ---: | ---: |
| Completed status | 81,791 | 79,485 |
| Review registration | 104,192 | 111,533 |
| Placement | 133,935 | 139,328 |
| Crew briefing | 131,364 | 136,757 |

All twelve parser modes have a title, a single Overview with one or two plain paragraphs, and a following procedure. The check caught a horizontal rule left in resume. The review opening distinguishes the sender, registration, council decisions, corrections and refreshed inputs before the five specialists. Existing checks still follow the alias, command, link and specialist routes.

The Codex entry fixture used the real context parser, pack and instruction assembly with simulated Git and a temporary project. A bare name led to routing for a brief and provisional resume context for a plan. Empty execute pointed to the top ready row. Explicit destination calls selected the project reviewer and taxonomy. Broken TOML produced a prep warning and a review refusal. The guide checks cover the choice of destination, confirmed resume versus context-only and limited worker duties. These checks do not establish compliance by a live agent. No new live panel was launched.

### Phase 4 measurements and evidence

The main skill fell from 71,325 bytes at `a2d1c014` to 32,058 in candidate 2.110.7. The table uses phase 1's full-file accounting, including shared guides and host-specific inputs. The first four rows use the same paths as before. The final two also charge the full succession procedure and, when named, the one-spec guide.

| Job | Claude Code before | After | Codex before | After |
|---|---:|---:|---:|---:|
| Completed status | 81,791 | 42,579 | 79,485 | 40,218 |
| Review through registration | 104,192 | 60,516 | 111,533 | 67,857 |
| Execution through placement | 133,935 | 84,558 | 139,328 | 89,892 |
| Local crew through briefing | 131,364 | 65,617 | 136,757 | 70,951 |
| Local board successor through takeover | 131,364 | 67,967 | 136,757 | 73,301 |
| Local named successor through takeover | 131,364 | 80,093 | 136,757 | 85,427 |

A local successor without cloud work skips board startup, rotation, cloud setup and every authoring reference. An inherited cloud event opens recovery without authorizing launches. The generated rotation and cloud messages still reach §§6 and 8. Worker briefs and handoff still use the Crew worker heading. The five role prompts load after council corrections. The output contract stayed byte-identical.

**PR choice.** Ordinary live named status and babysit now expose `Standing ship mode: <mode> (spec)`, `(settings)` or `unset`. Execute and handoff use live status at the PR decision. Local and published status retain their own paths. Graph nodes and worker briefs use plan-backed fields, then the same project fallback. A cleared board field ignores file auto. A missing frozen plan stops the decision. An explicit launch hold remains separate from a standing setting, including after approval.

**Coverage.** Fake records exercised the source change, stale file, clear and project fallback. Tests followed both displayed orders to the named actions and parsed the launch arguments. A stubbed host captured held and approved launches. These are checks of instructions and callers. They do not measure runtime tokens or prove compliance in a live crew or review.

### Phase 5 measurements and evidence

Candidate 2.110.8 at `5fb9d7f9` keeps the main skill at 32,058 bytes. The phase 4 file totals still apply. Both hosts now receive an additional copy of the opening before reading the full guide. These UTF-8 totals include that copy, excluding generated paths, formatting, persona bindings and project data as before.

| Job | Added opening | Claude Code | Codex |
| --- | ---: | ---: | ---: |
| Completed status | 0 | 42,579 | 40,218 |
| Review through registration | 723 | 61,239 | 68,580 |
| Execution through placement | 732 | 85,290 | 90,624 |
| Local crew through briefing | 615 | 66,232 | 71,566 |
| Local board successor through takeover | 615 | 68,582 | 73,916 |
| Local named successor through takeover | 615 | 80,708 | 86,042 |

The common files are SKILL and capabilities, plus native-entry in Codex and taxonomy in Claude Code. Review adds review and references/tools/sessions, plus taxonomy on Codex. Execution adds execute, resume and references/tools/worktrees. Oversight adds oversee-crew and references/tools/crew, then references/crew/succession and one-spec as applicable. Claude Code also reads status for its completed status path.

**Entry checks.** The selected producer signals the workflow during the original dispatch. Only a bare Codex invocation or the Claude stdin interpolation uses the signal. The actual Claude shell blocks ran in document order with the candidate script and isolated Git. The two review paragraphs preceded both taxonomy blocks. Explicit context stayed empty. The sh and zsh probes preserved multiline quoting and the no-Bun fallback. This checks the Claude entry without launching a live Claude review.

Codex checks covered the ordinary and alias review, provisional routing, failed project overrides, local reports, warnings, the paused successor and late refusal, waiting and paused execution, brief-only completion and a held PR group. A worker with a missing startup gate retained the stop. Restoring a missing document returned the overview even with a quoted stop in the handoff. The private assignment prefix matched its byte count and the appendix remained recoverable.

**Numbered review on Codex.** A separate author used a fresh source package in `workflow-context-e.rwRrXcW7/candidate`, with its own hub. Its version and package fingerprint matched the branch. The shop's only remote was a local folder. The author published `basket-credit` at `0e111c5`. Fixture commit `18d7042` then moved the source and test into `pricing/` and extracted the subtotal.

Replying only `1` to the actual menu opened one independent lead in the shop. Its skill attachment and returned guide path pointed to the same candidate. The first message preserved “For review, please pay attention to empty baskets.” separately from the author context. Both review paragraphs arrived ahead of the source warning and taxonomy. The lead registered at `f78643f` on the local board before loading the plan.

All four council reports returned. The lead corrected the paths and test command, required reuse of the existing subtotal and added a full-price order immediately after a credited empty basket. The revised phase already contained these changes when the lead refreshed the board for the specialists.

Five separate specialists returned sound verdicts using three concurrent slots. The principal engineer, integration architect, adversarial tester, code quality reviewer and prior art reviewer all appear in `reviews/2026-12-26-empty-basket-credit.md`. The review, lead and author agreed on participation and four corrections. The sole review commit `a5cc9a6` changed nine files under `docs/specs/basket-credit/`, including the review, decision ledger and phase guidance. The live task stayed open and unchanged. The shop was clean and its HEAD matched the local origin's main. This proves the candidate workflow on Codex, with no implementation or installed release involved.

### Combined candidate checks

Compare the main skill and the text actually needed before the first action for review, ordinary execution and crew succession. Record bytes and files, separately from workflow outcomes. A smaller main file with an equally large mandatory preload fails the purpose. Keep the earlier 10–20 KB suggestion aspirational. Avoid a size threshold that encourages dropping instructions.

In B and E use a disposable project with a local origin, isolated state, a correctable plan and a separate author. Verify the candidate path and version on both sides. A cached release can otherwise answer for the branch. Select **1** on the actual Next sessions menu with ordinary guidance and no coaching. Observe one receiving chat, registration, council and its corrections before five distinct specialist reports, verified synthesis, the saved review, ledger and plan changes, one scoped commit and publication to the local origin. Use a fresh fixture for E. Record the host, package, route and any missing evidence. A captured prompt proves delivery only. Never use the active CRM review as a fixture.
