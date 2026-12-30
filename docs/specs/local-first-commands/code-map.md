# Code Map — Local-First Commands

Load-bearing files this spec depends on or introduces.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/workspaces/shared-look.ts` | Who reads which folder in a look, and what is remembered after it | 1 |
| `skills/spec/tools/workspaces/remembered-scan.ts` | The folders as earlier looks found them. An unread one stays unknown | 1 |
| `skills/spec/tools/workspaces/history.ts` | One question to Git about the commits of all folders | 1 |
| `skills/spec/tools/sync/look-soon.ts` | When a process behind a command starts, for the remote or only for folders (`readFoldersSoon`) | 7a |
| `skills/spec/tools/sessions/proc-starts.ts` | Whether a session runs, asked once a minute | 7a |
| `skills/spec/tools/crew/crew-store.ts` | The crews' rows, parsed once per change of the hub (`readRows`) | 7a |
| `skills/spec/tools/tests/many-folders.ts` | A made-up clone with any number of folders that counts every Git command | 1 |
| `lint/one-way-out.ts` | The lint rule that names the one allowed path | 2 |
| `lint/exceptions.json` | What may still go around it, with counts | 2 |
| `skills/spec/tools/core/remote-git.ts` | `RemoteGit`: push, fetch and listRefs, each with a time limit | 2 |
| `skills/spec/tools/crew/origin-branches.ts` | Where origin's branches are read: asked for a start | 7 |
| `skills/spec/tools/board/catch-up.ts` | What the process behind a command reads: changed folders, then those that waited | `decision-waiting-folders-are-read-behind.md` |
| `skills/spec/tools/crew/listed-branches.ts` | The same from the hub, for a preview | 7 |
| `skills/spec/tools/claims/unsent-claims.ts` | Claims taken here that origin doesn't have yet | 7aa |
| `skills/spec/tools/sync/send-claims.ts` | Brings them there, and `claim-outcome.ts` settles who has the phase | 7aa |
| `skills/spec/tools/mainline/default-branch.ts` | The default branch that this computer knows | 7 |
| `skills/spec/tools/core/local-verbs.ts` | The Git words that stay in this clone, for the type and the rule | 2 |
| `skills/spec/tools/tests/one-way-out.test.ts` | Follows commands through their helpers | 2 |
| `skills/spec/tools/mainline/load-specs.ts` | How commands read specs: some with their links, or all | 3 |
| `skills/spec/tools/graph/around.ts` | Which specs belong to an answer | 3 |
| `skills/spec/tools/workspaces/edited-here.ts` | What this checkout has beside main | 3 |
| `skills/spec/tools/sync/bring-up-to-date.ts` | What a command waits for before it runs, and what it says when GitHub is silent | 4 |
| `skills/spec/tools/record/change-kinds.ts` | One row for each kind of saved change | 4a |
| `skills/spec/tools/commands/crew/send-before-start.ts` | Sends what a start depends on | 5 |
| `skills/spec/tools/crew/phase-text.ts` | Where a cloud worker's phase text comes from | 5 |
| `skills/spec/tools/plan/revision/steps.ts` | A draft in words that mean the same on every board, and those applied | 6 |
| `skills/spec/tools/plan/revision/saved-revision.ts` | A saved revision becomes a plan change again | 6 |
| `skills/spec/tools/plan/revision/save-here.ts` | Saves an approved revision once | 6 |
| `skills/spec/tools/plan/saved-new-plan.ts` | The plan of a new spec, as people here see it and as it is delivered | 6a |
| `skills/spec/tools/sessions/registration.ts` | What a session said it does, as it waits to be sent | 6a |
| `skills/spec/tools/plan/save-or-begin.ts` | Saves here, or writes the first thing on a project's board | 6a |
| `skills/spec/tools/plan/ops/placed.ts` | The number and file a new phase keeps | 6 |
| `skills/spec/tools/plan/replaced-rules.ts` | What a change replaced that its author had not seen | 6 |
| `skills/spec/tools/sync/who-is-told.ts` | Which sessions the commit of a change tells about it | 6 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/board/folder-look.ts` | `readNow` says which folders are read whatever is remembered. Only `all` may decide a start | |
| `skills/spec/tools/workspaces/shared-look.ts` | Who reads a folder, now or behind the command | `decision-waiting-folders-are-read-behind.md` |
| `skills/spec/tools/crew/listed-branches.ts` | Origin's branches as last listed, for previews. A start uses `origin-branches.ts` | `decision-waiting-folders-are-read-behind.md` |
| `skills/spec/tools/workspaces/folders.ts` | Paths and Git questions per worktree | |
| `skills/spec/tools/commands/crew/observe-board.ts` | How a crew looks at the board | |
| `skills/spec/tools/graph/nodes.ts` | Loads every spec | |
| `skills/spec/tools/dispatch.ts` | Says what each command needs of the board | |
| `skills/spec/tools/context/on-origin.ts` | What others left on origin, for whoever opens a spec, from the hub | 4 |
| `skills/spec/tools/sync/left-work.ts` | Brings the commits of others that a round only listed | 4 |
| `skills/spec/tools/sync/cloud-tips.ts` | What cloud workers pushed | |
| `skills/spec/tools/commands/crew/cloud-steps.ts` | What a cloud worker gets before it starts | |
| `skills/spec/tools/commands/crew/tick-selection.ts` | Holds a phase whose spec has unsent changes | |
| `skills/spec/tools/crew/prepare-cloud-branch.ts` | Merges main and refuses when it moved | |
| `skills/spec/tools/plan/intents.ts` | The planners of all saved kinds | |
| `skills/spec/tools/crew/worker-progress.ts` | Whether an unsent change holds a spec | `gotcha-unsent-changes-are-asked-four-times.md` |
| `skills/spec/tools/hub/change.ts` | Writes what looks found | `gotcha-a-later-look-voids-the-earlier-one.md` |
| `skills/spec/tools/plan/plan-diff.ts` | What counts as a changed phase | |
| `skills/spec/tools/plan/revision/save.ts` | Saves a plan change | |
| `skills/spec/tools/publish/revision.ts` | Pushes the documents of a plan change together with the board | |
| `skills/spec/tools/sessions/news-rules.ts` | What a session is told | |
| `bunfig.toml` | Lint rules | |

## External references

- Bun's guide for lint plugins: `node_modules/bun-types/docs/lint/plugins.mdx`
