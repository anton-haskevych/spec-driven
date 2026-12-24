---
date: 2026-12-23
wave: 0
lens: inherited
slug: cloud-session-facts-and-council
brief: product-brief.md
from: team-cloud-setup (CRM repo)
---

# Recon Wave 0: what is known before building

*Source of record, do not edit. From the CRM research of 2026-12-23, real cloud sessions, a council of four, and checks in the 2.101.0 code.*

## Proven in real cloud sessions
- Starts in 3 s, only from a terminal; a script can give it one. `claude -p "<text>" --cloud <id>` works from a script and woke a two-hour-old session in 18 s with its files intact.
- A quiet background wait held for 60 min. "Turn ended" looks the same for waiting, paused and done.
- The spec plugin loads once installed on the machine; the repo's settings alone don't install it. Reads of the board work after `set-head` and a full fetch.
- The session sits on its own `claude/…` branch unless told otherwise.

## By the docs, not tried
- GitHub access there refuses pushes to anything but branches (claims, board) and GraphQL (most `gh pr` commands).
- No command lists, reads or stops a cloud session. An MCP tool reads one: about 2,500 tokens a look.
- Permission modes there: accept edits, plan, auto.
- It shares the weekly limit: about 87% used in the week to 23 December with 2 to 5 sessions at once.

## Checked in code (2.101.0)
- 63 non-test lines compare with "claude" or "codex", 20 of them in `crew/` and `commands/crew/`. `start-request.ts:21` and `worker-ports.ts:104` treat everything else as Codex.
- A worker ends for the crew when its process is gone or it let go of its claim (`runtime/liveness.ts`). "Other machine" is already unknown. A cloud id read by the Claude host would count as "not running".
- `ended-work.ts:40-64`: ended with open tasks prints "Ready again" and the phase is offered again.
- `record-tick.ts`: a tick takes HEAD of the folder it runs in and says nothing when that is the wrong one.
- `slots.ts`: babysitters already take no slot, and the slot may be empty.
- `brief.ts:29` and `execute.md` → *Crew worker* tell a worker to claim and to run `phase park`.

## Council, 2026-12-23
| Reviewer | What was adopted |
|---|---|
| Linus Torvalds | Place, not a third runtime. One pure function from commits to ticks. "Done" is a claim |
| SpaceX engineer | A launch id on every commit, numbered messages, silence is unknown, own branch per launch, failure drills in the hand-run phase |
| Developer experience | Switches that cover every case first; `parked` and `done`; a *Cloud worker* section; the "off" tests |
| Founder as user | Plain words, one line per worker, questions on top, a stop, the weekly limit, one summary after sleep |

Not adopted: dropping the number of cloud workers for good. It comes last (phase 7), because a crew that fills the cloud by itself is what Anton asked for.

## Still open
Which branch a cloud session may push, how reliably a worker writes the notes, and what a phase costs: all three come from `team-cloud-setup` phase 3.
