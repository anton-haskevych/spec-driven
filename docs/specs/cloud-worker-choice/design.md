# Which cloud will do the work?

Anton asked for four cloud workers in Codex. All four spent Claude capacity. The [approved brief](product-brief.md) makes the destination predictable for anyone directing a crew. The [incident analysis](research/2026-12-25-wave-1-where-cloud-means-claude.md) found the choice being made repeatedly, even after a worker had been selected.

## What improves for existing Claude users

Start with the current Claude integration. A missing branch reading gives “Progress unknown” with a reason. A malformed acknowledgment leaves the real answer pending. When the crew stops tracking a worker, it says whether the remote turn actually stopped. Codex then inherits those same rules.

## Ordinary conversation

| I say | From Codex | From Claude Code |
|---|---|---|
| “Start phase 2” | Local Codex | Local Claude Code |
| “Run phase 2 in the cloud” | Codex Cloud | Claude Cloud |
| “Use Claude Cloud for phase 2” | Claude Cloud | Claude Cloud |
| “Use Codex Cloud for phase 2” | Codex Cloud | Codex Cloud |
| “Keep two busy in the cloud” | Refill on Codex Cloud | Refill on Claude Cloud |
| “Keep two busy in Codex Cloud” | Refill on Codex Cloud | Refill on Codex Cloud |
| “Keep two busy in Claude Cloud” | Refill on Claude Cloud | Refill on Claude Cloud |

No new command or setup question for an ordinary request. The overseer names the destination as it acts. No extra confirmation turn.

```text
“Keep two busy in Codex Cloud” (from Claude Code)
  -> Two cloud places · Codex Cloud
  -> Phase 1 · Codex Cloud · starting
  -> Phase 2 · Codex Cloud · starting
  -> Phase 1 · Codex Cloud · waiting for your answer
  -> “Keep the existing labels”
  -> Phase 1 · Codex Cloud · answer confirmed
  -> Phase 1 · work brought back
  -> Phase 3 · Codex Cloud · starting
```

Show the verified session link or the native thread ID alongside a running worker. Include the account or environment label when known and safe to display. If unavailable, say “Account unconfirmed” when asked. Never infer an account from the overseer's name.

## What carries over

- “Put two in the cloud” dispatches two once. “Keep two going” is a standing request. A one-off override leaves the standing choice intact. Existing workers count toward the crew’s cloud limit regardless of provider.
- A new standing request resolves afresh. “Keep two in Claude Cloud instead” with two Codex workers running leaves those workers alone. Say “The next openings will use Claude Cloud. Two Codex Cloud workers are finishing.” Changing just the local limits leaves the cloud choice alone.
- “Move phase 2 to Codex Cloud” while local saves the destination with the handoff. A move already in progress keeps its destination unless explicitly changed. An already running worker there is reported once. For a different active cloud, say “Phase 2 is running in Claude Cloud. Bring its work back before moving it to Codex Cloud?” Never run two copies. Automatic cloud-to-cloud transfer is outside this change.
- “Bring it back” retains pushes and continues locally through the existing return path. “Stop phase 2” prevents replacement of that phase. “No more cloud” stops new automatic starts, lets running workers finish and preserves the existing explicit move cancellation path. Show outstanding requested moves. Say “Automatic refills are off. Phase 2 is still scheduled to move to Codex Cloud.” If the user also cancels that move, check the cancellation before issue and report any worker already sent.
- Pause, restart, background ticks and a new overseer preserve the standing choice. Existing pre-upgrade cloud workers and standing requests remain Claude and are labeled as such. A fresh request follows the table.
- Local work, unrelated eligible phases, review and babysitting retain today's rules. Existing project and phase restrictions still apply.

## When something goes wrong

| Situation | What the overseer says and does |
|---|---|
| Selected environment unavailable | “Phase 2 couldn't start in Codex Cloud. The saved environment is unavailable. I haven't sent it elsewhere.” Give the actual reason and a useful next action. |
| Confirmation lost | “Codex Cloud returned a thread for phase 2. I’m checking whether it started.” Keep its claim and check the original attempt. |
| Branch unreadable | “Phase 2 · Claude Cloud · progress unknown. I couldn't read its branch.” Keep the last confirmed work and check again. |
| Impossible confirmation | “Phase 2 hasn’t confirmed your answer yet.” Keep the pending answer and its original number. |
| Busy while answering | “Phase 2 is still working. I’ll deliver your answer when it can take it.” Keep the answer through the next tick. |
| Worker quiet for about 20 minutes | “Phase 3 has been quiet for 20 minutes. It may need you.” Give the link to its chat. Keep its claim and start nothing else on that phase. |
| Provider needs interactive approval | “Codex Cloud is waiting for approval in its session.” Give the verified reference. Preserve the work and distinguish this from a project question the crew can answer. |
| Stop requested | “I asked the Codex Cloud worker to stop and save its work.” If tracking ends without proof, say “The crew stopped tracking phase 2. I can’t confirm the remote session stopped.” |
| First release, Codex refill requested | “I can send individual phases to Codex Cloud. Automatic refills there aren’t available yet.” Leave the existing policy unchanged and describe any active policy. |

## Decisions

| Decision | Chosen | Alternative considered | Reason |
|---|---|---|---|
| Cloud launch | Prepare the phase lane before writing its assignment | Rely on the overseer's checkout | The worker needs the same phase instructions and prerequisite code even when the crew started earlier. |
| Order | Prove the shared contract with Claude first, then implement Codex | Develop the two paths together | A working Claude path gives us a baseline and exposes assumptions before another provider depends on them. |
| One crew | Use the existing WorkerHost contract and shared observer | Copy Claude's crew flow into a Codex integration | The same branch, question and claim must have one owner and one interpretation. |
| Selection | Resolve once at a new request and persist the result | Reuse the current tick's app | A background process or replacement overseer can differ from the requester. |
| Storage | Extend the existing run and move records, use the worker's host | A provider registry in a second store | The existing transaction already decides who may start. |
| Missing or failed destination | Explain and keep that assignment from switching automatically | Reuse local fallback after failed dispatch | A local retry can spend the very account the user avoided. Independent local capacity is still useful. |
| Environment | Use a matching saved environment when bound, otherwise the provider's normal project selection | Require a new project configuration for every cloud | Most requests need only the provider. An explicit choice must never be silently substituted. |
| Launch evidence | Retain partial identity, then use turn and branch evidence | Treat the first printed ID as success | Codex prints an ID before submitting work. |
| Client lifetime | Enable named launches. Report a quiet worker with its link and never replace it on silence | Keep selection off until approval waits are visible after disconnect | [Anton's decision](ledger/decision-quiet-codex-worker-asks-the-person.md). [The trial](research/phase-1a/2026-12-26-1.3-trial.md) proved that remote work continued and met no approval. |
| Communication | Reuse numbered messages, branch acknowledgments and ticks | Introduce separate polling and retries per cloud | One sequence lets both providers reject invalid confirmations and recover lost replies consistently. |
| Delivery | One phase first, refills second | Wait for all scheduling changes before first use | An explicit request becomes useful earlier without silently routing an unsupported refill. |
