---
kind: decision
applies-to: [phase 1a, 2, 3, load-bearing]
created: 2026-12-26T00:25:25-08:00
---

# Keep the Codex thread binding separate from the attached turn

The [one-thread trial](../research/phase-1a/2026-12-26-1.3-trial.md) established that an accepted answer can finish after the CLI disconnects. It also showed a targeted interrupt in an independent reconnect. Only the attached client can request that interrupt today. Signal delivery and client exit leave the remote result unconfirmed.

Keep the synthetic claim, native thread and client attempt separate. The thread comes only from a verified CLI receipt. Persist a new turn key before each issue, including same-number retries. A concurrent push can confirm arrival before the ID is saved. Preserve the pushed tip and add only the matching missing receipt. Late approval changes use the current turn key even after the message clears.

**Before enabling Codex selection**, establish visibility of late approvals and their resolution across process exits. CLI 0.180.0 exits when it reports a wait. A later native observation or an owned client must supply the missing signal. Tests inject resolution on a still-owned stream. The real trial exercised no approval. A verified wait retains the assignment and pauses automatic silence decisions. Explicit stop deadlines still apply.
