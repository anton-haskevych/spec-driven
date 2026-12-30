# Phase 3: council on the plan (2026-12-30)

Council: Linus Torvalds (whole design, layers), flight software engineer (handovers, tests), developer experience (the agent that receives it). Input: the plan beside this file. All three keep the shape: `showCrew` decides, the signal carries the role, one renderer delivers.

## Adopted

| What changes | Why |
|---|---|
| The table from role to files is `context/crew-delivery.ts`, beside `execute-delivery.ts`. `showCrew` names a role and never a file | Linus |
| `--guide` is read and removed in `spec.ts` alone | Codex's bare request signals already. No other parser or usage line has to know it (Linus) |
| Whoever may only ask for the crew gets `succession.md`, and the operating guide by name for after a confirmed takeover | No second briefing and no operating steps before that. A chat that lost its crew lands here (Linus, flight) |
| Whoever may start or succeed is told before the blocks that the operating guide counts once `crew start` gave it the crew | A start can still be refused (flight, DX) |
| A crew that was handed off has no owner. It is never read as "this session" | `whoseRun(undefined)` says `own` (flight) |
| More leaves the common guide: launch refusals, the note format, update lines, dead-end repair. Numbered headings stay with their trigger | The four moves first proposed don't make it fit (DX). Tool output and other guides cite the numbers |
| `cloud.md` is named when the crew has cloud work, never delivered | 11,000 characters never fit (Linus, DX) |
| `SKILL.md` sends both modes to the answer's procedure | It said to read the guide that now arrives (Linus) |
| A budget test with a long briefing | A fallback is no delivery (Linus, DX) |
| The cloud brief says how to check the plan, brief the reviewers and review the result, and no longer looks for installed skills | DX |

## Not adopted

- **Entry file alone until the crew is owned, then a second call for the guide** (flight). That is a second briefing. Every changing command checks the owner again, so a loser with the guide can change nothing.
- **No guide at all for a former owner** (Linus). The user may ask for the crew back there. It gets the takeover rules, which begin with who may.
- **Read the owner again just before the signal** (flight). The same window stays after it. The commands decide.
- **Match a sitter whose start nobody confirmed to its row at merge** (flight). An older gap in who a session is, outside this phase.
