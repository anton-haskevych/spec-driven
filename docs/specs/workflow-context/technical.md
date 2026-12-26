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

Compare the main skill and the text actually needed before the first action for review, ordinary execution and crew succession. Record bytes and files, separately from workflow outcomes. A smaller main file with an equally large mandatory preload fails the purpose. Keep the earlier 10–20 KB suggestion aspirational. Avoid a size threshold that encourages dropping instructions.

In B and E use a disposable project with a local origin, isolated state, a correctable plan and a separate author. Verify the candidate path and version on both sides. A cached release can otherwise answer for the branch. Select **1** on the actual Next sessions menu with ordinary guidance and no coaching. Observe one receiving chat, registration, council and its corrections before five distinct specialist reports, verified synthesis, the saved review, ledger and plan changes, one scoped commit and publication to the local origin. Use a fresh fixture for E. Record the host, package, route and any missing evidence. A captured prompt proves delivery only. Never use the active CRM review as a fixture.
