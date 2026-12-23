---
kind: gotcha
applies-to: [phase 7+]
created: 2026-12-23T07:52:34-08:00
---

# One git status in CRM uses every core, so several at once only wait for each other

A single status of 77,000 files takes 0.16 s on ten cores, six together took 2.4 s. What counts is how many run, not that they run side by side. So folders take turns (`workspaces/folder-rules.ts`): two per look plus the own one, started before the rest of the board is read. A folder is read at once only when it is at another commit or when work stopped there.

Two things follow. A kept count of edits may be older than the session document beside it, and then the document's count is shown (`board/folder-look.ts`). And "nobody works on this" must not come from kept facts when somebody acts on it: placement reads a file plan from disk in every folder, because a missed tick would make a second folder for the same phase.
