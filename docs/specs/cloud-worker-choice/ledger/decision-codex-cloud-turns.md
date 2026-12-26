---
kind: decision
applies-to: [phase 1a, 2, 3, load-bearing]
created: 2026-12-26T00:25:25-08:00
---

# Keep the Codex thread binding separate from the attached turn

The [one-thread trial](../research/phase-1a/2026-12-26-1.3-trial.md) established that an accepted answer can finish after the CLI disconnects. It also showed a targeted interrupt in an independent reconnect. Only the attached client can request that interrupt today. Signal delivery and client exit leave the remote result unconfirmed.

Keep the synthetic claim, native thread and client attempt separate. The thread comes only from a verified CLI receipt. Persist a new turn key before each issue, including same-number retries. A concurrent push can confirm arrival before the ID is saved. Preserve the pushed tip and add only the matching missing receipt. Late approval changes use the current turn key even after the message clears.

**Late approvals.** Visibility across process exits was the condition for enabling selection. Anton replaced it with [a rule for quiet workers](decision-quiet-codex-worker-asks-the-person.md). CLI 0.180.0 exits when it reports a wait. The real trial exercised no approval. A verified wait still retains the assignment and pauses automatic silence decisions. Explicit stop deadlines still apply.

The [named crew trial](../research/phase-2/2026-12-26-2.7-trial.md) confirmed one answer and delivery. The synthetic cloud claim on the board retains the legacy Claude source encoding even on a Codex launch. Use the worker's host for routing and display. Without its row the provider is unknown. The native thread alone addresses a reply.
