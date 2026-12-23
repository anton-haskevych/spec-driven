# Phase 7, tasks 7.4 and 7.6: where the time still goes, and what to cut (2026-12-23)

Traced in a copy of CRM (main and 19 folders, 8 of them complete, 11 with spec documents only) on this Mac at load 14 to 18. `origin` was on the same disk, `gh` a stub of 1.2 s. The copy ran in a sandbox that can't write outside itself. Paths start at `skills/spec/tools/`. Nothing had changed since the run before.

| Command | Now | Of that `status` | Notes |
|---|---|---|---|
| `list` | 2.3 s | 1.1 s, 4 folders | |
| `plan show` | 4.5 s | 1.1 s, 4 folders | asks the remote twice by itself |
| `ready` | 0.3 s | none | |
| `crew tick` | 4.0 s | 2.4 s, 6 folders | |
| `crew launch`, new folder | 31.9 s | 3 rounds, about 10 s | `git worktree add` alone 16.4 s |

## The seam, by cost

1. **Too many `status` at once.** One takes 0.16 s when the Mac is quiet and uses all ten cores, so six together take 1 to 2.4 s. `board/folder-look.ts:53` always reads the folders whose session document reports work, for as long as it does. `workspaces/folder-rules.ts:37` reads a folder with a busy session in every look, however fresh its facts are. The phase says older than a minute.
2. **Counting unpushed commits waits for the statuses** (`board/folder-look.ts:63`), 0.2 to 0.3 s. It needs nothing from them.
3. **Placement reads every folder.** `trees/place-system.ts:86` loads the board with `local: true`, and that has no hub, so no memory: 17 statuses, 4.2 s, and the record from Git once more.
4. **`plan show` asks the remote itself.** `plan/revision/assignments.ts:39` lists and fetches all claims (0.4 s here plus reading them, on a real network about a second more). `crew/spec-branch-start.ts:72` lists all branches, only for a spec without a crew.
5. **The record's paths are sorted again for every spec.** `record/view.ts:29` sorts about 2,000 paths on each `paths()`, and `readSpecPrDocs` and `readSpecQuestions` call it per spec: 0.13 s of each board.
6. **Git through Apple's wrapper.** `core/git-process.ts` starts Xcode's Git directly, but only when `/var/db/xcode_select_link` exists. macOS makes it only when somebody chose an Xcode. Here it is missing, so each of 25 to 60 calls took 11 ms instead of 5.
7. **`git remote get-url origin`** five to eight times per command (`workspaces/clone-hub.ts:7`, `record/ref.ts:34`), 8 ms each. The hub's `clones` table has the project of each clone.

Left as they are: `ps` (50 ms, three to five times in a tick), `git worktree add`, Markdown (0.13 s).

## Plan

1. Git directly from the default Xcode when none was chosen (done while tracing, the copy can't work without it).
2. Folder rule: a folder is due when nobody read it since it is at this commit, or when what is known is older than a minute. Of those due, folders where somebody was at work since come first, then the one that waited longest. At most three per look. A session document that is newer than the last read counts as work, so folders with reported work need no rule of their own.
3. Unpushed commits are counted beside the statuses.
4. Placement loads the board from the hub like everybody else. What it decides by, the one folder it takes, it still checks live.
5. `plan show` takes the claims from the hub. The branch check before a start stays live, for the one spec it asks about.
6. `paths()` sorts once per view.
7. `fromHub` finds the project by the clone's Git folder and asks Git only for a clone the hub doesn't know.

## Testing estimate

- First test, in `tests/board-folder-look.test.ts`: a folder whose document reports work and that was read after the document's last write isn't read again within the look, and its counts still show. Today it asks `a status` each time.
- `tests/folder-rules.test.ts` has the rule as a pure function. The three cases there change with it.
- `plan show`: a test that the runner sees no `ls-remote` when the hub has the claims. `tests/after-round.ts` gives the round.
- Placement has `trees-place` tests with fakes. Whether one of them counts statuses is open.
- `paths()` and `fromHub` keep their callers' tests. No new test for speed.
