---
kind: decision
applies-to: [phase 3, 4, 4a, 4b, 4c, 4d, 4e, 4g]
created: 2026-12-17T17:02:43-08:00
---

# Verify crew progress before acting

The original approval allowed event hints. Anton subsequently deferred 4f. First make starts, continuation and polling reliable, then remove repeated setup and broad reads. One wait checks relevant workers and local state every 20 seconds and remote state every 60 seconds by default. Revisit events only for a demonstrated gap. No subscription or event check is required to ship.

Use the same published plan, assignment and eligibility rules for preview and action. Keep local pending changes visible separately. Recheck consequential decisions with current evidence. Preserve a hold on the affected work when a read fails. A clean tree without a claim can also follow a completed claim and release.

The 2.93.6 wait missed an approval for over 23 minutes. In disposable runs both hosts also finished from incomplete or unpublished progress. See [the evidence](../research/phase-4/2026-12-17-startup-and-feedback-recon.md) and [the implementation contract](../technical.md#4-reliable-parallel-startup-and-crew-monitoring).

Keep the handled state in the run's `Handled changes` section. Only tick can acknowledge an observation. Save it after successful retirement using a checked write. Recording it before release changed the run even when a mismatched checkout prevented release. A wait may return the same blocker twice before tick. After tick, its unchanged reason can sleep.

When narrowing claim reads, keep the group layout and the distinction between a fresh mirrored take, a takeover, an offline claim and an existing claim. Only a fresh assigned non-lane take can combine a PR lookup and standard publication. A claim save skips hooks. A rejected standard push must leave the claim intact and the branch unpublished. See the [disposable replay](../research/phase-4c/2026-12-17-4.4-replay.md).

Use the original published view when queued intents overlay a plan. A pending write for another spec can coexist with completion. Validate every declared phase and question target. For delivery, a babysitter report alone cannot prove that a PR is green and held for review. Match the published head, label and check result or verify the recorded merge.

Accept a verified completed handoff with the original identity even after steering or unload. Leave the Codex chat intact. Do not make a failed pre-claim start manufacture a handoff. For interrupted work, preserve the checkout and progress. A missing terminal listing or dropped reply cannot alone prove that the old writer is gone. Keep recovery in the existing tick and protect a successor against late cleanup.

Keep the launch visible while retiring its reservation. The run's `Closing worker` section binds the checked outcome to one generation, entry and receipt. If the same receipt survives, check it again. If removal succeeded, finish the saved log and continuation. A different receipt stops that cleanup. A partial phase may already be in flight and absent from the ready lane. Keep `Continue phase` until the next receipt reaches the launch list, including recovery after an interrupted send.

The ordinary Codex history scan runs newest first. Match the oldest input and newest final answer in the original turn. At session end, save evidence of empty terminal lists for the root and its idle helpers when available. Check actual command exits and helper histories again at completion. Keep restricted readers strict. The [incident replay](../research/phase-4/2026-12-17-worker-brief-and-recovery.md) and the disposable tests cover different evidence from a live release.

Codex can list a helper under its own session ID while an idle detail read reports the worker's session ID. During ordinary shutdown, accept either ID on each observation. Verify the helper ID, checkout and spawn parent independently against the recorded work. Require matching update times and states, complete descendant coverage and finished activity. A stale handoff cannot authorize cleanup after the launch key changes.

A helper's `subAgentActivity` item with kind `interacted` can point back to its direct parent. Exclude only that interaction from child discovery once the parent is established. Keep independent spawn evidence and all other activity in the ancestry check.
