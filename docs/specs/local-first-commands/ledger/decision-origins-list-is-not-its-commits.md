---
kind: decision
applies-to: [phase 4+]
created: 2026-12-29T22:05:36-08:00
---

# What origin lists and what is in a clone are two questions

`context` says who left what without asking origin. Once a minute a round also lists every branch and every copy of unsaved work into `remote_refs` (`sync/remote-refs.ts`), with a time of its own, `synced.left_at`.

- **All branches, not only named ones.** The plan was to ask for the branches of claims and PRs. Then a branch without a row could be gone or never asked for, and a spec in files has no PR document to name its branch. This repository has about 260 refs.
- **Never listed is "not checked", never "nothing".** A round of a version before 31 keeps the board young and doesn't list these, so `leftDue` starts a look by itself.
- **A commit is brought by a process of its own** (`look-main.ts --bring`), outside the 45 s of a round. A round starts it when something is missing in its clone, and so does a pack in another clone. Until it is there, the pack says that it is on its way. `edits restore` still fetches live.
- **SCHEMA is 31,** because the branch of phase 6 has 30. If that one merges second, it needs 32, or a hub opened here first never gets its column.
