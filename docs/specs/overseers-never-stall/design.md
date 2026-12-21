# Autonomous crew scheduling

## The promise

Anton starts an overseer as usual. He can leave the conversation while the crew works. The plugin handles routine decisions and only asks for help when an actual choice, conflict or permission remains. The [brief](product-brief.md) covers both Codex and Claude Code across projects.

A real [experiment](research/2026-12-20-wave-3-isolated-experiments.md) completed two dependent jobs in one active turn. When the shell outlived that turn, the event arrived but the next launch was refused. The coordinator needs its own limited right to continue the run.

## One ordinary run

```text
User starts or resumes a crew
  → verified overseer delegates routine work for that run
  → local coordinator observes changes and checks current state
      ├─ Nothing actionable → sleep with a fallback check armed
      ├─ Ready, no room → wait in the machine queue
      ├─ Eligible and admitted → start worker and verify pickup
      ├─ Worker finished → verify handoff and return to selection
      ├─ Choice required → notify the owner once, keep independent work moving
      └─ Paused, transferred or finished → stop new starts under this grant
```

Start and resume say exactly what can continue after the reply. The first release covers one unambiguous next worker in a named crew. It stops at the existing PR boundary. Closing the tab leaves that verified permission intact. An explicit pause or stop wins. If a host cannot reach the owner, keep the question visible on the next ordinary status or resume. No fake user reply, forced worker interruption or chat negotiation.

## Fairness example

A has three workers, B has two and an independent worker uses the sixth place. C has none. B, C and A request more work in that order. A cannot join while at its own cap. When A returns one place, B gets the first opportunity if still eligible. C gets the next one. If two become free together, B and C each get one. A successful crew rejoins at the back if it has more eligible work.

A crew that pauses, disappears or stops having eligible work gives up its unused offer. Once work might have been sent, that place stays accounted for until the outcome is known. A blocked worker is never silently killed.

## What Anton sees

| Situation | Example |
|---|---|
| Normal progress | “Phase 1 delivered. Phase 2 started.” Available in status without interrupting the conversation. |
| Full machine, empty crew | “Waiting for a worker · 6 of 6 busy · second in line.” |
| Local limit | “All 3 crew places are in use. Two more phases are ready.” |
| Human decision | “Phase 4 needs your release approval. Phase 3 is still running.” |
| Uncertain delivery | “Worker start unconfirmed. Its place is reserved while I check the original request.” |
| Paused | “No new starts. Two existing workers are finishing.” |
| Failed observation | “Worker status unavailable. Last confirmed state retained.” Show who is affected and the next check. |
| First release, verified | “I can start the next worker after you leave. I’ll stop at PR review.” |
| No verified coordinator | “Automatic starts are off. Current workers can finish.” Mention a foreground wait only while it is actually running. |
| Finished | Report the existing verified completion or review hold. Never infer delivery from an empty roster. |

## Decisions

| Choice | Alternative considered | Why |
|---|---|---|
| Run an on-demand local coordinator after the reply | Keep a shell alive and ask the model to restart it | The yield control proved that the shell alone loses scheduling authority. |
| Delegate routine actions and retain existing checks | Give a daemon all controller permissions | Launch eligibility can be checked mechanically. Approval, takeover and release decisions belong to their current owners. |
| Give each scheduling pass its own short-lived process | Run blocking commands directly in the shared coordinator | A slow origin would delay every crew. Recovery also needs proof that the launcher exited. |
| Keep delegation in a versioned run section | Write a separate grant beside the run | Strict readers reject extra files. The state change and revocation can share one conditional write. |
| Reuse one machine-wide admission decision with FIFO among eligible crews | Per-project queues or fewest workers first | Projects compete for the same six places. Arrival order is predictable and cannot be reset by repeated requests. |
| Save offers and send targeted local socket hints | Broadcast to all models or rely on directory events | The lab saw slow filesystem outliers. A missed signal must not lose the offer. |
| Recheck on events and on a bounded fallback | Poll everything frequently or trust every notification | Some stops and remote changes have no reliable local event. Duplicate signals are common. |
| Share equivalent observations | Share authorization or cache the whole board globally | Fresh ownership and scope checks remain local to the action. |
| Keep the user's current workflow and limits | Add setup commands, a permanent service or a new queue UI | Existing start, pause, resume, transfer and status are enough. |

## Scope

Keep existing PR holds, deployment permissions and worker communication. No higher cap, priority override, tab styling, forced interruption, replacement of the board or automatic approval. Measure scheduling decisions and actual starts separately from model requests, recovery and elapsed time.
