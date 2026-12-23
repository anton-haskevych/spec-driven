# Keeping a crew going across conversations

## What Anton should experience

The [brief](product-brief.md) describes a recurring interruption. Near the end of a long conversation, Anton has to notice the remaining space, ask the overseer to write down his corrections and arrange the next session himself. The crew should handle this from a single ordinary start, for one spec or a whole board.

```text
Start once → run the crew → finish a decision near the limit
                  ↑                       ↓
                  │           fresh conversation reads instructions
                  │                       ↓
            verify the result ← transfer control once
                  ↓
           stay paused if requested
```

Workers, reviews and their limits stay attached to the crew. An overseer keeps its role even if another agent asks it to implement a fix. The outgoing conversation remains available for reference. A user returning there sees where the crew went.

## Example across three conversations

1. Anton says “Keep both reports private. Use the new format for the weekly report.” A worker for each report starts.
2. He corrects the format for the weekly report. Only its worker needs that correction. The daily report stays private. The decision and its reason remain available after the first switch.
3. During the second switch he says “Finish the weekly report and pause.” The incoming overseer sees that instruction before assigning more work. Both reports remain private. No one has permission to publish them.
4. When Anton returns, the active conversation identifies the completed work, anything still running, the stopping point and the decision needed to continue. It can retrieve his wording without replaying the whole conversation.

## What happens at a switch

| Situation | Outcome and example wording |
| --- | --- |
| Routine switch succeeds | One update in the old conversation with a working destination. “Overseer 3 took over. Two workers are running. The review hold remains.” |
| Waiting for a slot | “Overseer 3 took over. Waiting for a worker slot.” Preserve the existing place where valid. Never count a new chat as productive work. |
| A question needs Anton | “The crew is waiting for your decision on the release. Continue in Overseer 3.” Keep the existing question and answer history. |
| Finish this phase and pause | Finish only the named work within existing authority, collect other active handoffs and stop new starts. “Phase 7 is complete. The crew is paused.” |
| Hand off for later | Record the stopping point and leave the crew paused. No automatic successor while paused. |
| Take over and explain first | “I have control. The crew is paused. Here is what finished, what remains and what I recommend.” Wait for resume intent. |
| Recover this item only | “The assignment is recovered. No other work started. The crew remains paused.” Report a refusal with the same limits. |
| Launch fails before pickup | “The new conversation did not start. I still have control. Two workers are running.” Recover the original attempt automatically when possible. |
| Pickup succeeds but progress stalls | “Overseer 3 has control. One worker's handoff is unconfirmed. I’m checking it before assigning that work again.” Continue unaffected work where permitted. |
| Conversation history unavailable | “I recovered the crew and its saved decisions. The last correction about the weekly report is incomplete.” Hold the affected choice until resolved. |
| Finished crew | Show the existing completion result. A conversation nearing its limit cannot restart completed work. |

Use actual counts and specific blockers. Link to the Codex thread or identify the Claude session by title and ID. Routine checks stay quiet. Never ask Anton to paste a generated prompt, provide a token or reapprove an unchanged mandate.

## Decisions

| Choice | Alternative considered | Why |
| --- | --- | --- |
| Rotate a fresh root in the same app at 650K, earlier for a smaller effective window | Continue with automatic compaction or use the old worker warning as the trigger | Anton selected 650K. The fresh session starts before a forced summary and keeps the same working environment. |
| Save relevant words and decisions as they change | Extend the last 30 excerpts or summarize at the end | Long-lived instructions can disappear before the first switch. A crash can prevent a final summary. |
| Keep a private history and a short current briefing | Publish conversations to the shared board | Workers need scoped guidance. Other projects and teammates do not need private conversations. |
| Verify a successor before switching, then verify its first outcome | Hand off immediately when the terminal opens | A chat can open without taking control. An owner can acquire control while scheduling stays stuck. |
| Reuse the ordinary coordinator for pending recovery | Depend on the old model to finish or run a separate supervisor | The old chat may disappear. The existing coordinator already observes this machine's crews. |
| Keep automatic rotation separate from deliberate pause and manual takeover | Resume after every transfer | Explain-first, recovery-only and later pickup all require the original stop to survive. |
| Deliver shared behavior before independent host releases | Release both launchers in a single change | Existing handoffs improve first. Terminal and Desktop issues can then be resolved independently. |

The [research on lost steering and pauses](research/2026-12-21-wave-2-continuation.md) supplies the failure cases. Cross-app automation, changing worker limits, broad conversation archiving and expanding review or release authority are outside this spec.
