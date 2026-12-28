# One request, one result

A person has several Codex and Claude Code sessions open. One writes a plan, a second checks another plan and a third hands work to a teammate. Each session should explain only what matters for its request.

## Flow

```text
Named request
  ├─ Read or join → locate target copies → protect edits → return the plan
  └─ Publish → capture committed changes → prepare independently
                 → check latest destination → conditional write → confirm
                         ↓ incompatible edits
                   keep both versions and continue other work
```

The first release can wait for delivery. The final release adds a safe local stopping point before the network step. A reviewer who already has the exact saved version can read it. A new worker that reads from the remote waits automatically for that version. A board card by itself proves only that the card was saved.

## Words people see

| Situation | Example |
|---|---|
| Another session has other work | “Directory published. Other local changes stayed here.” |
| Saved and recoverable, with delivery pending | “Directory saved on this computer. You can close this session. Publishing continues.” |
| Remote confirms acceptance | “Directory published.” |
| The same plan changed after capture | “Directory published. Your newer edits are still here.” |
| A requested start needs the remote copy | “Directory is saved here. You can close. Your requested worker is waiting for publication.” |
| A competing edit changes the same decision | “Both versions of the booking rule are saved. They disagree about the cutoff. Other plans are continuing.” |
| Remote reply missing | “Checking whether Directory arrived. No action needed.” |
| Local persistence failed | “Directory is still in this checkout. Keep this session open while I secure the save.” |

A recovered attempt has one current result. Keep technical details with the attempt. Preserve a real partial result such as documents already published while the branch still needs reconciliation. Never report that a claim was released or a worker started without that evidence.

Report a stale checkout separately from the send. Keep the close warning for newer unsaved work on this plan. If delivery stops after the author leaves, show the affected plan, reason and who can resolve it in the next ordinary status or session view. Keep automatic recovery quiet.

## Decisions

| Choice | Alternative considered | Why |
|---|---|---|
| Scope named sends by committed paths and a known base | Sync and push the entire checkout | Unrelated commits currently veto the request or travel with it. |
| Ask Git only about relevant paths | Reuse the broad scan with a longer timeout | Repeated directory walks consume the capacity other sessions need. |
| Plan cleanup before checking holders | Check all holders on every close | Empty cleanup has no files to protect. |
| Coordinate the final update per destination | Lock the source branch or retry the whole handoff | Separate branches still compete for the same destination. |
| Save locally and deliver independently | Run a slow push inside the existing board sender | Board and claim traffic must progress during a long hook. |
| Prove one failure at its caller per release | A separate verification phase | Each change has a concrete failure to remove. Ship it when that proof and the normal gate pass. |
