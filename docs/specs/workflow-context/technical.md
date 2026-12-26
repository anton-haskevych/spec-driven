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
| execute | Respect the selected phase, ownership, stale stops, preflight and code council, then implement and verify. | Worker rules, task path, PR gate, transition into handoff |
| update | Route evidence, knowledge and changes to the appropriate records. | Plan revision, ledger, code map |
| handoff | Run update, preserve pending work, reconcile, commit, finish and report. | Publication route and conflict recovery |
| babysit | Follow the assigned PR, respect hold and existing merge authority. | Failed checks, review feedback and merge recovery |
| oversee-crew | Read the crew briefing first. Identify new, incoming, continuing or superseded owner. Preserve scope, pauses and workers. | Startup, takeover, rotation, one-spec scope, PR event or requested cloud operations |
| status | Preserve requested source, warnings and exact report. Stop. | Legacy layout when applicable |
| list | Preserve scope, filters and local-only behavior. | Board views, backlog or requested page |

When execution with no target selects another mode from the top ready row, enter its guide in the same chat and apply the authorship rule there. A numbered launch creates the existing fresh session. Same-chat transitions read the destination overview at the top of its guide without replaying a state-changing entry. A successor uses the live crew briefing, including unresolved instructions, rather than reconstructing authority from the departing chat.

## Level 1 delivery contract

- Use a shared read-only helper in `skills/spec/tools/context/` with the active package directory and an already recognized mode. Reuse the mode allowlist and existing Markdown tooling, including `core/markdown.ts` if suitable. Extract only the opening overview. A short sentinel paragraph in tests should appear once before a large pack. Later headings, examples, project prose and other modes cannot supply instructions.
- **Codex.** `runtime/codex/entry.ts` already decorates bare requests. Keep the workflow and guide path, then add the overview before the pack, taxonomy and persona paths. Preserve role overrides and delegate mechanics. Keep workflow ordering in the guide. The launch message still assigns the correct role before the first tool call. `runtime/codex/invocation.ts` maps overseer requests directly to a briefing. Reuse that result exactly once.
- **Claude Code.** Use the existing main skill interpolation at `spec.ts context -`. Keep the quoted stdin path, multiline arguments, alias routing and hooks. Place the overview before bulk reference output, including taxonomy. Keep ordinary explicit context calls and all command consumers unchanged. Preserve manual routing to the same mode guide when Bun is unavailable.
- **No pack.** `commands/context.ts` intentionally returns an empty string for several modes including review. A known workflow can still receive its overview. An unresolved request gets routing help only. Do not dispatch a second time to get an overview. No new network work, synchronization, session registration or claim.
- **Output boundaries.** Keep completed status/list responses, local and published reads, checks, JSON, command passthrough, worker startup refusals and writer protection unchanged. Never put actionable steps ahead of a stop. Failures in overview extraction must not hide an existing result. If overview text alone is unavailable, point to the full selected guide. Preserve existing package and permission refusals. Reject malformed or missing overviews in package tests.
- **No schema migration.** Keep command signatures, package pins, assignment identification, revision checks, permissions, board records and hub format. Add no role inferred solely from a launch title or quoted text.

## Evidence

Compare the main skill and the text actually needed before the first action for review, ordinary execution and crew succession. Record bytes and files, separately from workflow outcomes. A smaller main file with an equally large mandatory preload fails the purpose. Keep the earlier 10–20 KB suggestion aspirational. Avoid a size threshold that encourages dropping instructions.

For the original incident, use a small disposable project with a local origin, a correctable plan and an independent author. Select **1** on its actual Next sessions menu, with ordinary guidance and no coaching. Observe the receiving chat, registration, council before specialists, five distinct reports within available slots, verified synthesis, applied corrections, ledger and plan state, one scoped commit and publication. Distinguish the host, package and route tested. A captured prompt proves delivery only. Preserve partial evidence if a host cannot run. Never use the active CRM review as a fixture.
