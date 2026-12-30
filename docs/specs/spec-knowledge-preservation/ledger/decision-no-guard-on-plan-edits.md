---
kind: decision
applies-to: [general]
created: 2026-12-30T00:57:10-08:00
---

# No guard on plan edits

PR #215 refused a plan or an edit that left a requested result without a labelled task. It is closed without a merge. Anton, 2026-12-30: "what if we truly need to edit the task, or what if we need to remove the task? Seems like it's just blind prohibitions", then "just overthinking, overengineering that doesn't really develop any value for us".

- **Both real failures happened while a plan was written.** An agent left requested phases out of its proposal (2026-12-28), and a phase lacked the reasons from the chat. No case of a later edit losing a request was found.
- **The guard could not see the first failure.** It knew only the requests that the author had already listed.
- **What helps instead** is the author comparing the plan with the conversation, and a reviewer asking whether someone without the chat could do the phase.
- With the guard went the labels, the check at sending, the version comparison during a review, and new notices to running workers. Bring one back only after a real case, and first as a message that stops nobody.

Anton asked that requested work never gets lost. An agent answered with a check in code (`99c7ce661`), and the plan and its review made it stronger. Comparing the plan with the chat was enough. Before a review hardens a mechanism, ask whether anybody needs it (`create.md`, *Cut what nobody asked for*).
