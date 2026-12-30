---
date: 2026-12-29
wave: 1
lens: implementation
slug: what-commands-read
brief: product-brief.md
---

# Recon Wave 1 — What each command reads

*Source of record — do not edit. The report of one read-only explorer, whole. What was checked afterwards is in the synthesis of this wave.*

## Read side of local-first commands: reconnaissance

Paths are relative to `skills/spec/tools/`. **[V]** means I read it in code, **[I]** means inferred. Nothing was run or edited.

### Findings that matter most

1. **A named look runs `git status` in every worktree.** [V] `board/folder-look.ts:67-72`, `workspaces/scan.ts:61` (`livePaths` = all trees), `scan.ts:107-109`. It writes nothing back to the hub.
2. **A crew's whole-board look takes the same path.** [V] `commands/crew/observe-board.ts:19` passes `names: []`, and `[]` is truthy. It skips `startReads` (`board/load.ts:128`) and uses the all-specs pathspec including the glob (`workspaces/folders.ts:34,36`).
3. **`--local` board reads are the most expensive full scan.** [V] `started` exists only for `from === "hub"` (`load.ts:128`), so `knownNow` starts from an empty map (`folder-look.ts:93`). Every live folder gets merge-base, diff and status, and nothing is remembered. This probably explains the 13 to 21 s `context list --local` [I].
4. **Only a full, non-`--local`, hub-backed board updates `hub.folders`.** [V] The only `rememberFolders` caller is `folder-look.ts:80`. Named looks, crew ticks, `trees` and `--local` never write it, so a crew-heavy day can leave it very old [I].
5. **The named status still uses a glob**, against a project lesson. [V] `folders.ts:37` against `gotcha-git-status-glob-pathspec-walks-untracked-dirs`. The comment at `folders.ts:71` warns of the same thing.
6. **Read paths can reach the network** even after the refresh:
   - `mainline/load.ts:91` calls `bringCommit`, which fetches a missing commit (`core/bring-commit.ts`). [V]
   - `defaultBranch` can call `gh` when `origin/HEAD` is unset (`core/run.ts:181`). [V]

### Per command

Shared preamble for commands marked `board:` in `dispatch.ts` (without `--local`): `bringUpToDate` runs a round if the hub is over 15 s old (PRs 120 s), waiting at most 5 s for another session's round (`sync/bring-up-to-date.ts:5-9`, `dispatch.ts:145`). [V] A round is `ls-remote`, fetch and `gh`. A read can therefore pay network time.

| Command | Facts and where they come from | Grows with |
|---|---|---|
| **plan show** (`commands/plan.ts:36-41`, refreshes) | `observePlans` (`crew/observe-plans.ts`): hub record, claims, PRs, main docs; live sessions (`~/.claude/sessions` + `ps`); a named folder look over the spec and its in-flight overlap peers. `showPlan` (`plan/revision/view.ts`): this checkout's spec files, every other spec folder missing from main, workers and claims from the hub (`:77`). Then `planReadiness` → `previewCrew`: crews, workers, host liveness, settings | **worktrees** (one status each, plus merge-base and diff when the head moved), specs, claims |
| **plan revise** preview (`plan.ts:50-53`, no refresh) | As above with `[spec, ...also]`. `prepareRevision` (`plan/revision/preview.ts`): disk files and blob hashes, `loadNodes` over all specs on disk, wait graph, assignments `"hub"` (`:86`) | **worktrees**, specs |
| **ready** (`commands/ready.ts`) | Without `--order` (`:45-56` region, `readyFor`): spec folders on disk and hub record only, no worktree scan. With `--order`: `observePlans` and `previewCrew` (`ready.ts:45`) | specs; **worktrees only with `--order`** (the 116 s median is probably this [I]) |
| **list** (board) / **board** (`commands/list.ts`, `board.ts`, `display-board.ts`, `board/load.ts:101-241`) | Default branch, `worktree list` (read more than once), hub `synced`/record/claims/PRs/tips/main docs, this computer's claims, Claude and Codex sessions, session docs from the record, full folder look, `left-behind` status for each closed claim, `log` for main ahead (`:184`), main behind, ancestry per PR document (`:188`), backlog files and import history (`:190`), `git config user.name` | **worktrees**, specs (all main docs loaded and parsed), branches/PRs, claims, sessions |
| **list table** | `listSpecs` on disk, hub record, `loadNodes` (every spec), backlog files, one `git log` | specs, cards |
| **context list** | `--local` goes to `localProgressOr` → `localBoard`, a cold full scan (finding 3). Without `--local`, `contextPack` returns `""` for `list` (`context.ts:59,95`); the board comes from `spec.ts list`. I could not explain wave 0's 34 s non-local figure from this path | **worktrees**, specs |
| **context status** (`commands/context.ts:117-190`) | Spec folder glob, hub record, `planProblem`, **`loadNodes` over every spec** (`:141`), doctor, claims held by others (hub, `ps`, session files, Codex evidence), neighbourhood, ready set, release checks (hub), settings, playbooks, card and session lines from the record, `worktree list` for claims here. Many `fromHub` calls, each running `git remote get-url origin` (`workspaces/clone-hub.ts:21`) | specs, claims. No worktree scan |
| **context execute** | All of status, plus, when continuing and not an assigned worker, **live network** in `context/pick-up.ts`: `ls-remote` for saved copies, `fetchClaims`, `pinDefault` of the phase branch; then all lessons and references from disk. A person's run also does `releaseLeftClaims` and `sweepFolders` first (`crew/release-left.ts`), which **writes** | specs, claims, lessons, branches |
| **trees place** (not `board:`, so no refresh) | `trees/place-system.ts:94` loads **all** main specs (unscoped), `worktree list`, hub claims, session list and Codex, read twice; a plan in files is read from disk **in every worktree** (`:125-129`); live `pinBranch` fetch; `git status` in the chosen folder | **worktrees** (files plan), specs |
| **trees prune** (`trees/prune.ts`) | `sendFirst`, mainline from **origin**, `gh pr list` merged (200), `merge-base --is-ancestor` per worktree, reflog, `pinDefault` per lane | **worktrees**, branches, specs |
| **board `--local`** / lanes / `--json` | `--json` returns the whole model; the lane word only shapes text | same cost as the board |
| **graph** (`commands/graph.ts:16`) | **Only files of this checkout**: `loadNodes(projectDir)` with no record, so no hub and no git. Joined specs' marks come from frozen `progress.md`, so it can be wrong [V for the source, I for the effect] | specs |
| **crew overseer** (`crew/show-crew.ts`; `board:` true through `crew-actions.ts:16`) | Crew, workers, questions, instructions (hub); old chat transcripts; host liveness per started worker; per cloud worker the record plan. Only for someone who may take over: live sessions, `savedWork` → `loadBoardInputs` (**named** with `--spec`, otherwise the full remembered look), and last words of the old chat | workers, specs, **worktrees** for a possible successor |

### Hub: what it holds, how it stays current, how old it can get

Schema is `hub/schema.ts`.

| Facts | Table | Kept current by | Staleness |
|---|---|---|---|
| Read times and problems | `synced` | each round | tells the rest |
| Board record and unsent changes | `documents`, `unsent` | round; local writes at once | about 15 s when commands run; "live" under 60 s (`record/shared-record.ts`). No bound if nothing triggers a round |
| Main's spec docs | `main_documents` at `docs_tip` | **lazily by a reader** (`mainline/main-documents.ts`, `filesFrom`, only when `commit == main_tip`) | matches a commit or is not used |
| Claims | `claims`, `claim_attempts` | round; own claims at once | about 15 s; local claims immediate |
| PRs and CI | `pulls` | round, every 120 s | 120 s, or the last answer with a note |
| Remote branches, cloud pushes | `branches`, `tips`, `cloud_tips`, `cloud_observations` | round | about 15 s |
| Crews and workers | `runs`, `workers`, `crew_questions`, `run_notes`, ... | written by crew commands | current as written; liveness is asked live |
| Releases, main folder | `release_checks`, `main_folders` | post-round settle, `follow` | as of the last run |
| Folder facts: head, main, merge base, committed spec names, edited paths, edited specs, `checked_at`, `busy` | `folders` | full board looks only | **files have no upper bound** |

`look-soon.ts` also starts a background look from hooks (over 120 s old, or 15 s on reopen). I saw no periodic timer besides waiting crews [I].

**No home in the hub** (read from git or disk each time) [V unless noted]:
- The worktree list itself: heads, branches, locked, prunable.
- Spec file contents in any checkout. `folders` holds only names and paths.
- Commits on no remote. Deliberately counted each time (`folder-look.ts`, `commitsAhead`).
- Ancestry and merged status per worktree. Only the merge base is kept.
- Full status of merged folders with no commits off main.
- "Unreadable", "timeout" or "missing" state. A failed read contributes no row.
- Live sessions; local main ahead; default branch and `origin` URL (`clones` exists but commands still ask git); `_playbook` settings; lessons; git user name.
- Prune's merged PR heads and reflog evidence.

### How an edit in another worktree becomes known today [V]

- **A new commit:** the head in `worktree list` changes, remembered files are dropped (`scan.ts:66`) and the next full look reads that folder.
- **Uncommitted edits**, in a full board look:
  - The folder the command runs in is always read.
  - Two others per look, longest unread first, only those older than 60 s (`folder-rules.ts:23-36`). At 300 folders one rotation takes about 150 looks.
  - A folder is read at once when its session is seen to have stopped (`:38-45`). A busy one is not.
  - A session document reporting `ahead` or `edited` keeps a merged folder watched.
  - The board prints "new edits in other folders checked up to X ago" once over 60 s (`board/render.ts:202`).
- **A named look or placement:** reads every folder from disk.
- **Hooks do not feed `folders`.** `hooks/spec-writes.ts` records Write and Edit into a per-session tmp file that only the Stop hook's warning reads. Bash and editor edits leave no record. `noteTurnEnd` asks the sender to copy a phase folder's unsaved work to origin, which is not a read-model update.
- **A merged folder** (no commits off main) is skipped by a full look unless claimed or reported (`scan.ts:107`), but read by a named look.

### Why a named look differs, and what remembering would break

**Who chose it:** commit `c4f009255` (overseer-recovery phase 8, PR #191). Spec at `docs/specs/overseer-recovery/phases/phase-8-isolate-workspace-and-launch-failures.md`, evidence in `research/phase-8/`. [V]

**The reason:**
- One slow unrelated folder failed the whole scan under a shared deadline and stranded unrelated crew work.
- A late scan could also overwrite newer remembered facts.

**The fix:**
- "Use fresh path-limited status", with a timeout per command rather than per scan.
- Unreadable folders are reported per checkout, not as a total failure.
- "A scoped result never replaces full status."
- A later commit in the same PR: ask git even at a known commit, because a locked, inaccessible folder had returned an empty list and read as clean.

The named path reuses only values fixed by commit pairs (merge base, committed names). Working copies always get their own status (`scan.ts:137`, comment).

**What would be wrong with remembered file facts:**
- A tick or plan edit made since `checked_at` is missed. `crew` could start a finished phase or make a second folder for it. The ledger says "nobody works on this" must not come from kept facts when someone acts on it.
- `claim take` (`claims/world.ts`, named scan for a plan in files) and revise preview could treat changed work as untouched.
- Merged folders and never-read folders have **no** file facts stored, so memory reads them as clean.
- Locked, unreadable, missing or timed-out folders would look clean. `crew/workspace-overlap.ts:18` would lose the `incomplete` rows that hold overlapping starts.
- The second look after placement would agree with the first by construction.

### Risks and gotchas for the spec

- **The full board still grows with worktrees.** When main moves, every folder not at main needs a new merge-base (`folders.ts:44`, up to 0.36 s each in a large repo). The unscoped scan has one 15 s deadline and fails the whole look (`scan.ts:46,139-143`); partial results are kept. [V]
- **The specs dimension is separate from worktrees.** `status`, `execute`, `graph` and the board parse every spec. Fixing worktree scans alone leaves this [V; wave 0 measured 0.92 s].
- **`observePlans` without a session id** skips the board and scan entirely (`observe-plans.ts`), so measurements from a bare shell look falsely fast.
- **Wave 0's one claims read from origin during preview:** I did not locate its caller.

### Reusable

- `sync/shared.ts` `readShared`: one consistent read of record, claims, PRs, tips and main.
- `workspaces/folder-store.ts` and `hub/change.ts:170` `rememberFolders`: lease-ordered writes, evicting only from a confirmed listing.
- `workspaces/folder-rules.ts`: pure freshness rules.
- `mergeBaseOf` and `committedSpecs`: caching keyed by commit.
- `IncompleteFolder`: the existing way to say "unknown, not clean".
- `AsyncRunner` with `localGitReaders` (`core/local-git.ts`): an existing no-network wrapper.
- `tests/board-folder-look.test.ts` (fake clone that records each git call), `tests/workspace-scope.test.ts`, `tests/isolated-launch.test.ts`.

### Lessons that apply

In `docs/specs/_ledger/`:
- `gotcha-git-status-glob-pathspec-walks-untracked-dirs` (see finding 5)
- `gotcha-clean-check-across-worktrees-stats-every-file`
- `gotcha-workspace-scan-skips-trees-with-no-commits-off-base`
- `gotcha-squash-merged-branch-is-not-an-ancestor`
- `gotcha-board-lane-json-is-the-whole-model`
- `gotcha-remote-claims-never-read-as-done`
- `gotcha-trees-place-reads-pr-group-from-base`
- `gotcha-session-files-span-every-repo`
- `gotcha-find-project-dir-is-not-the-git-root`
- `gotcha-bun-glob-scan-throws-on-missing-cwd`
- `gotcha-git-name-only-quotes-non-ascii-paths` (still unfixed in `context/infer-spec.ts`)
- `gotcha-apple-git-wrapper-doubles-every-call`
- `gotcha-base-cache-key-must-change-with-its-contents` (names `mainline/base-cache.ts`, which I did not see in `mainline/`; the same rule now fits `FILES_LAYOUT`)

In `docs/specs/fast-spec-operations/ledger/`:
- `gotcha-one-status-uses-every-core`
- `gotcha-facts-that-move-without-an-event`
- `gotcha-a-second-look-needs-newer-data`
- `gotcha-a-finished-phase-of-a-file-plan-looks-open`
- `gotcha-git-calls-a-folder-clean-that-is-not`
- `gotcha-an-older-copy-looks-like-news`
- `decision-a-merge-base-is-kept`
- `principle-confirmed-and-unsent-stay-apart`

In `docs/specs/overseer-recovery/ledger/`:
- `gotcha-placement-scan` ("ask for a scan newer than placement")
