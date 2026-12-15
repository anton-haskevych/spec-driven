# Choose the tool for each session

Anton uses Claude Code across his daily work and wants to use Codex with Astra immediately where it is ready. Model preferences will change. Choosing another host should leave the project, rules, approvals and work in progress intact.

## What success looks like

Start a spec in the normal project checkout. Prepare the brief, do research and create the plan in the same conversation. Each project uses its own board by default. The project keeps its prose in `docs/specs/`. Respect existing plans and explicit settings. Ask for an independent review, execute a phase, hand off and continue in either tool with the same ownership, approvals, lessons and work in progress.

Keep the existing agent-operated experience. Follow the initiating host unless the user explicitly chooses another. Retain native model, permission and sandbox settings. Ordinary conversations incur no spec context or expensive session checks.

## What the user decides

“Run this spec” means keep eligible workers moving through handoff and replacement until the run ends or is paused. One request covers the routine work within its scope. A restart recovers that same job. “Show me what’s ready” changes nothing.

A clear idea, direct execute, explicit update, handoff or valid session selection needs no second yes. Interactive resume still offers a chunk and waits for the user to choose. Keep brief and design choices, genuine review disagreements and actions that require human permission. Explain a hold and continue unrelated work. See [CP1](ledger/decision-confirmation-parity.md).

## Five levels of adoption

| Level | User outcome | Phases |
|---|---|---|
| 1 | Use current Codex on an isolated chunk and inspect the real project without changing it | 1, 2, 2a and 2b |
| 2 | Execute existing specs in isolation with automatic feedback and fresh pickup | 4, 4c, 4d |
| 3 | Continue existing specs across hosts and support planning and independent review in isolated and managed projects | 2c–2w, 4a, 4b and 4e–4l |
| 4 | Launch follow-up sessions, babysit PRs and supervise workers while isolating decisions that need Anton | 3, 3a–3p, 3ga, 3gb and 3gc |
| 5 | Catch compatibility drift as either host or the plugin evolves | 6 |

These levels describe the original rollout. The [current priority](progress.md#assignment-priority) is to make the ordinary daily workflow usable, starting with planning. Each outcome includes refactoring and testing the shared path. Keep any unverified host, shared writes and unattended actions explicit.

## Scope

The [inventory](workflow-parity.md) covers all 12 public modes, 33 current command families, seven canonical agents, project overrides, hooks, interactive and unattended behavior. The inventory baseline is 2.70.4. Compare the pre-port 2.51.0 experience as well. Recheck against main on every delivery. Preserve all Claude behavior and test any deliberate improvement.

Support the verified local configuration first. Prove additional homes, daemons, terminals or remote environments before claiming coverage. Ship all required plugin assets in source and use native installation and update mechanisms.

## Boundaries

No second spec format, board, scheduler, provider framework, automatic model routing, custom updater or clone manager. Keep personal harness maintenance separate. Verify project guidance, memories, guards, browsers and MCP tools where a real workflow uses them. Do not copy credentials, install user-specific wrappers as a prerequisite or change approval rules.
