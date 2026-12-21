# Fast, reliable commands

## What the agent should experience

The [approved brief](product-brief.md) asks for a faster result with fewer interruptions. An author can finish a plan without being asked to approve the same save twice. An overseer can keep running a crew even if one worker stops responding. Both can tell what actually happened.

Two incidents set the boundary. The author of Ship Completed Phases was blocked by a version lookup before publishing. A later instruction to a babysitter reached the send step, but the reply never arrived. The worker still had a claim after the PR merged. These incidents need different handling. See the [measurements](research/2026-12-20-wave-0-command-waterfall.md) and [replays](research/2026-12-20-wave-2-safe-recovery.md).

## One request

```text
Existing command
  ├─ Local question → read relevant local evidence → result and freshness
  └─ Live operation → check caller, scope and ownership
       ├─ Denied or changed → preserve work and explain the actual conflict
       ├─ Transient failure before dispatch → recover within the same request
       └─ Dispatch → confirmed → normal result
                    └─ Reply missing → check the original effect
                         ├─ Confirmed → continue from that step
                         ├─ Proved absent → revalidate before a safe attempt
                         └─ Uncertain → hold this effect, continue independent work
```

The user never needs to run a diagnostic command, manage a service or provide a retry phrase. A real approval, change of scope or choice of owner stays with the person who can decide it. A pause always wins.

## Examples

| Situation | Expected behavior |
|---|---|
| A short discovery delay clears | Publish once and give the normal remote result. Keep routine diagnostics out of the conversation. |
| Discovery remains unavailable | “I couldn’t verify the current session. The save stopped before Git ran. Your commit is intact.” Include the stage and measured wait in the agent's diagnostic. |
| Git accepted the commit but the connection closed | “I verified the original commit on main. I didn’t send it again.” If newer work superseded the document, report both facts. |
| Only the feature branch arrived | “The branch is published. I’m checking whether the plan reached main.” Resume at the document step only with sufficient evidence. |
| A worker cannot be read | “I couldn’t read this worker. Its slot stays reserved. I checked the other PR and confirmed its merge.” Report only actions actually completed. Preserve earlier acknowledgements. For a missing reply, say what remains unconfirmed, that nothing was resent and when the next check runs. |
| A held PR merged outside the crew | Reconcile the published change when authorized. Verify shutdown and release separately. Keep a disputed reservation visible. |
| Several files changed | Return each issue with its file and one summary. A clean file cannot hide a missing or invalid sibling. |
| Local status has pending edits | Show their effect with the existing pending warning. If a frozen plan is unavailable, say so. Never show it as a new, empty spec. |

## Decisions

| Decision | Choice | Strongest alternative | Reason |
|---|---|---|---|
| First improvement | Measure the entire save while removing a redundant operation | Instrument everything before changing behavior | The original stall is already isolated to discovery. Ship a useful improvement and its evidence together. |
| Repeated startup | Use one observation per decision. Reuse verified endpoint selection only when still provable. | Run the existing full discovery process for every command | This process can dominate the tail. Keep it for cold, custom or unclear cases. |
| Long waits | Attribute elapsed time to the stage and remove unnecessary calls | Raise timeouts and retry a whole command | A larger deadline leaves repeated work intact and cannot make a second send safe. |
| Lost replies | Reconcile each destination or worker operation independently | Repeat the last command when the thread looks idle | Delivery, present state and ownership are independent facts. |
| Validation | Share setup across one change set | Keep invoking the complete command per file | Sixteen launches were observed during one planning session. Per-file results and correction checks still matter. |
| Progress | Narrow local inputs and show their limits | Refresh the entire project before every answer | Local questions should stay useful offline. Explicit published results still require fresh evidence. |
| Architecture | Use existing command, transport and Git boundaries | Add a permanent service or private OS-specific check immediately | Neither has demonstrated an end-to-end advantage with equivalent behavior under failure. |

## How to judge success

Compare the same inputs and machine before and after each release. Report the normal, slow and failed cases separately. The primary evidence is fewer redundant calls, lower end-to-end wait and the correct outcome during interruption. Count duplicate sends, lost edits, wrong owners, stale success reports and unnecessary approval questions. Any such regression blocks that change. No absolute timing threshold belongs in a unit test.
