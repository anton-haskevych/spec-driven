---
kind: decision
applies-to: [phase 3, 4, 4a, 4b, 4c, 4d, 4e, 4f]
created: 2026-12-17T17:02:43-08:00
---

# Verify crew progress before acting

Anton approved reliability first, then removing repeated work, then earlier feedback. Polling remains sufficient by itself. An event can advance a read. A worker status, a claim file, a plan version or a queued tick alone cannot authorize launch, release or completion.

Use the same published plan, assignment and eligibility rules for preview and action. Keep local pending changes visible separately. Recheck consequential decisions with current evidence. Preserve a hold on the affected work when a read fails. A clean tree without a claim can also follow a completed claim and release.

The 2.93.6 wait missed an approval for over 23 minutes. In disposable runs both hosts also finished from incomplete or unpublished progress. See [the evidence](../research/phase-4/2026-12-17-startup-and-feedback-recon.md) and [the implementation contract](../technical.md#4-reliable-parallel-startup-and-crew-monitoring).
