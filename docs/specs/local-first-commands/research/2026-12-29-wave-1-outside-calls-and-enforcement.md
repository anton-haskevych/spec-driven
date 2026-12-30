---
date: 2026-12-29
wave: 1
lens: implementation
slug: outside-calls-and-enforcement
brief: product-brief.md
---

# Recon Wave 1 — Outside calls and enforcement

*Source of record — do not edit. The report of one read-only explorer, whole. What was checked afterwards is in the synthesis of this wave.*

## Boundaries and enforcement: recon

All paths are under `skills/spec/tools/` unless they start with `/`. The root is ``. Nothing was modified and `spec.ts` was not run. I did not run lint or tests, so claims that code "passes" come from reading the config and tests.

### Headline findings

1. **170 shipped files under `tools/` start a process or reach outside**, out of 1075 non-test files. Another 4 shipped non-TS files do too.
2. **There is no single outside path.** 51 files name `systemRunner` or `systemAsyncRunner`, in 79 non-import lines.
3. **Nothing bans `gh`, network Git verbs or `Bun.spawn` in most folders.** The lint Git ban covers only pure rules, `plan/ops`, `crew/actions`, `plan/revision`, `commands/crew` and `pr/actions`. Even there a helper such as `leasePush` gets through.
4. **Bun 1.5.0 does support custom lint rules**, as ESLint plugins (documented, not executed).
5. **Network runs inside the foreground of most planning commands.** `dispatch.ts:145` calls `bringUpToDate` before any command with `board` true and no `--local`.

### (1) Inventory

#### Method and limits
- **Files:** a regex over `.run(`, `.out(`, `Bun.spawn`, `node:child_process`, `fetch`, `Bun.serve` and `WebSocket`. `hub/replace.ts:48` matched only on SQLite `insert.run`, so it is excluded.
- **Reach:** static import closure from each `dispatch.ts` command and each background entry. It is an upper bound, since importing a file is not calling it.
- **Cardinality:** `*` means I read the loop or call. Unmarked is inferred from names and arguments.
- **Missing from the rows:** about 100 files reach outside only through helpers (listed after the table).

#### Legend
- **Kind:** N network, L local Git, P other program, S starts our own process, W wrapper or runner.
- **Reach:**
  - `all`: about 24 to 30 commands plus the background processes and often hooks.
  - `board`: ready, list, board, publish-docs, resolve-docs, close-check, crew, finish, launch, trees, plan, page.
  - `hosts`: context, ready, list, board, close-check, claim, crew, finish, launch, trees, plan, page, plus coordinator, documents and Codex hooks.
  - `send`: publish-docs, resolve-docs, merge-back, push, close-check, crew, finish, plan.
  - `trees`: close-check, crew, finish, launch, trees, sometimes publish-docs and resolve-docs.
  - `bg`: background processes only.
- **Waits:** F means a person or agent waits, B means detached, FB means both.
- **Cardinality:** 1 once per run; W per worktree; B per branch; S per spec; P per phase or claim; C per commit; R per PR; F per batch or file.

#### core, hub, hooks
| File:line | Kind | Reach / waits / cardinality |
|---|---|---|
| core/run.ts:62,77,153,167,177,181 | W; N `gh api` at 181 | all, FB, 1 per call* |
| core/git.ts:12,23-27 | W, L | all, FB, per call* |
| core/local-git.ts:11,16 | W | board, F, per call* |
| core/ask-origin-once.ts:10 | W | finish only*, F, 1 per folder |
| core/off-limits.ts:13 | L `remote -v` | all, FB, per push or removal from source* |
| core/remote-push.ts:29 | N push | all, FB, per ref |
| core/bring-commit.ts:10,15 | L, N fetch | all, FB, C |
| core/fast-forward.ts:10,23-44 | L | 17 commands + bg, FB, per folder |
| core/git-status.ts:20 | L | all, FB, per call |
| core/merge-tree.ts:11 | L | 18 commands + bg, FB, per merge |
| core/tracking-ref.ts:12,14,29 | L | all, FB, per ref |
| core/land-on-main.ts:59 | L (N through helpers :45,:51) | phase, pr, focus, ship, owner, spec-status, plan, others; FB; 1 + retries |
| core/run-in-terminal.ts:32 | P pty | hosts, F, per cloud start |
| hooks/codex.ts:105 | W, 1200 ms cap | Codex hook, F, every step* |
| hooks/unsaved-work.ts:128 | W, 3.5 s budget | Stop hooks, F, per written tree* |

#### board, claims, close, context, commands
| File:line | Kind | Reach / waits / cardinality |
|---|---|---|
| board/load.ts:234 | L | board, FB, 1 |
| board/main-ahead.ts:22,32 | L | board, FB, 1 |
| claims/held.ts:35 | L | 13 commands + bg, FB, 1 |
| claims/managed-store.ts:25,57-71 | L | all, FB, per store open |
| claims/origin-claims.ts:17,34,48,73 | N ls-remote, fetch; L | 15 commands + bg, FB, 1 batch* |
| claims/remote.ts:30,75,85,86 | N push, ls-remote; L | 15 + bg, FB, P (branch at 75) |
| claims/revision-claim.ts:23 | N push | plan, F, 1 multi-ref |
| claims/world.ts:73 | L | close-check, claim, finish; F; 1* |
| close/gather.ts:97-159 | L | publish-docs, close-check, finish; F; C |
| close/origin-seen.ts:46-65 | L | same, F, B |
| close/scope.ts:47,50,54 | L | same, F, 1 |
| context/branch-documents.ts:42,62,69 | L | context, F, per file |
| context/infer-spec.ts:7,21,23 | L | context, F, 1 |
| context/last-sign.ts:25 | L (+`pinDefault` at :73) | context, claim, finish; F; per held claim |
| context/plan-author.ts:30,33 | L | context, F, S |
| context/record-work.ts:61 | L | context, close-check, claim, finish; F; 1 |
| context/saved-edits.ts:27 | L | same + edits, F, 1 |
| commands/claim-push.ts:15,23,31 | L | claim, close-check, finish; F; 1 |
| commands/crew/background-ticks.ts:32,80 | S | crew + coordinator, B, per crew at work* |
| commands/crew/isolated-turn.ts:16 | S | coordinator, B, per worker* |
| commands/crew/worker-hosts.ts:22-28 | W | hosts, FB, per host call* |
| commands/display-board.ts:26 | L | list, board, crew, page; F; 1 |
| commands/edits.ts:29 | L | edits, F, 1 |
| commands/finish.ts:79,118 | L | close-check, finish; F; 1 |
| commands/join-from-tree.ts:21,23 | L | crew, join, plan; F; 1 |
| commands/origin-status.ts:55-113 | N ls-remote ×2-3, fetch; L | `context status --published`, F, 1* |
| commands/page.ts:45,115 | P `open`; localhost fetch | page, F, 1* |
| commands/plan.ts:77,81 | L | plan, F, 1 |
| commands/pr/log.ts:52,54 | L (+`ghClient`) | pr, F, 1 |
| commands/publish-docs.ts:42 | L | publish-docs, close-check, finish; F; 1 |
| commands/push.ts:35,61 | L | push, close-check, finish; F; per cleared commit* |
| commands/resolve-docs.ts:43-79 | L | resolve-docs, F, 1 |

#### crew, doctor, launch, mainline, old-files, page
| File:line | Kind | Reach / waits / cardinality |
|---|---|---|
| crew/branch-history.ts:23 | L (+gh lists, `pinDefault`) | ready, crew, plan; FB; S, B |
| crew/completion.ts:112 | N ls-remote | ready, close-check, crew, finish, launch, trees, plan; FB; S* |
| crew/finished-work.ts:10 | L | context, ready, claim, crew and others; FB; C |
| crew/join-release.ts:11,12 | L | crew, FB, per release |
| crew/kept-work.ts:20-25 | N ls-remote + fetch; L | crew, FB, **B, one round trip each*** |
| crew/land-cloud.ts:48-73 | N push, ls-remote, fetch; L | crew, FB, per cloud worker |
| crew/prepare-cloud-branch.ts:20,34,69 | N ls-remote; L | crew, FB, per cloud start |
| crew/prepare-worker.ts:50 | L | crew, FB, per worker |
| crew/read-branch-changes.ts:39-86 | L (+`pinDefault`) | pr, crew; FB; B |
| crew/read-cloud-branch.ts:17 | L | broad, FB, per cloud worker |
| crew/read-landed-work.ts:43,72 | L (+`pinDefault` :81) | ready, pr, claim, crew and others; FB; C, B |
| crew/read-release-contents.ts:85,132,173 | N fetch; L | pr, crew; FB; per release, C |
| crew/reconcile-launch.ts:34 | N ls-remote | crew, FB, per unsettled launch |
| crew/review-launches.ts:38 | N `gh api` | pr, crew; FB; R |
| crew/shared-lane.ts:65,78,79 | N ls-remote; L | ready, crew, plan; FB; per ready row, then W* |
| crew/spec-branch-start.ts:72,74 | N ls-remote; L | ready, crew, plan; FB; S |
| crew/worker-ports.ts:73,77 | L | context, claim, crew, finish, launch; FB; per worker |
| doctor/file-check.ts:108-131 | L | doctor, context, spec-file hook; F; per file |
| doctor/gitattributes.ts:10 | L | doctor, context, crew; FB; 1 |
| launch/document-starts.ts:141,143 | L | crew, launch; FB; per start |
| launch/open-terminal.ts:18 | P tmux, osascript | crew, launch; FB; per launch |
| mainline/committed-files.ts:39,59,95 | L | all, FB, 1 batch |
| mainline/load.ts:43,90 | L (+`pinDefault` :73) | board, FB, 1 |
| mainline/main-documents.ts:34 | L | all, FB, 1 |
| old-files/ask-remote.ts:47 | L | crew, sender; FB; per old clone |
| old-files/claims-and-changes.ts:135 | L | same, FB, per old clone |
| page/script.ts:93 | browser fetch | page, a person in the browser, per answer |
| page/server.ts:60 | listens (`Bun.serve`) | page, B, 1 per clone |

#### plan, playbook, pr
| File:line | Kind | Reach / waits / cardinality |
|---|---|---|
| plan/frozen-progress.ts:8,11 | L | record, F, S |
| plan/git-ancestry.ts:5 | L | 13 commands + bg, FB, C |
| plan/lane-delivery.ts:76 | L | merge-back, close-check, crew, finish; FB; 1 |
| plan/merge-proof.ts:97,111 | L, N fetch | 15 + bg, FB, C or R |
| plan/previous-delivery.ts:17-22 | L | merge-back, claim, crew, finish; FB; per phase |
| plan/push-gate.ts:40 | L | send + pr, claim; FB; per push |
| plan/record-tick.ts:64,80,82 | L | phase, push, merge-back, question, card, crew, others; F; per tick |
| plan/release-request.ts:84,88 | N ls-remote; L | ready, pr, send, claim, launch; FB; S |
| plan/tidy-holders.ts:35,37 | N fetch; L | crew, join, plan, upkeep; FB; S |
| plan/tidy-later.ts:10 | S `spec.ts join --tidy` | close-check, finish, documents; B; S* |
| plan/upkeep-archives.ts:16 | L | upkeep, B, per root |
| plan/upkeep-holders.ts:29,36 | N ls-remote; L | upkeep, B, 1 then B |
| plan/upkeep-soon.ts:15 | S | after any changing command, B, at most hourly* |
| playbook/settings.ts:80 | L `remote get-url` | all, FB, **on every `loadSettings`, about 50 call sites*** |
| pr/actions/gh-writes.ts:49 | N gh | pr, F, per write |
| pr/actions/rerun.ts:54 | N gh | pr, F, per failed check |
| pr/babysit/wait.ts:81,86,88 | N gh; L | pr wait, F, per poll |
| pr/gh-lists.ts:19 | N `gh pr list` ×2 | 24 commands + bg, FB, 1* |
| pr/gh.ts:38 | N gh | 17 + bg, FB, per R or run, call budget* |
| pr/load-layout.ts:19 | L | push, publish-docs, merge-back, crew and others; F; 1 |
| pr/observe.ts:27 | N `gh api graphql` | pr, close-check, crew, finish, page, rounds; FB; 1 batch* |
| pr/release-github.ts:19 | N `gh api` | 24 + bg, FB, per request |

#### publish, record
| File:line | Kind | Reach / waits / cardinality |
|---|---|---|
| publish/atomic-push.ts:29 | N push | crew, plan; FB; 1 |
| publish/commit-onto.ts:11-55 | L | all, FB, per commit made |
| publish/destination-turn.ts:19,28 | L | 16 + bg, FB, 1 |
| publish/doc-pins.ts:12,18 | L | send, launch; FB; per pin |
| publish/doc-proposal.ts:21,30,49 | L | resolve-docs, F, 1 |
| publish/doc-queue.ts:117,137 | L | publish-docs, resolve-docs, crew, launch and others; FB; per queued save |
| publish/doc-receipts.ts:45,74 | L | all, FB, per receipt |
| publish/held-commits.ts:14-26 | N push; L | all, FB, per held ref |
| publish/managed-sync.ts:24,25 | L | resolve-docs, F, 1 |
| publish/merge-back.ts:36-122 | N fetch; L | merge-back, close-check, crew, finish; FB; 1 |
| publish/publish.ts:96 | L | send, FB, 1 |
| publish/push-commit.ts:22-44 | N push, fetch; L | crew, sender; FB; per tick commit |
| publish/push.ts:66-102+ | N fetch, push (hooks, 10 min limit) | 20 + bg, FB, 1 |
| publish/resolve-docs-sides.ts:46,67 | L | resolve-docs, F, 1 |
| publish/resolve-docs-tree.ts:56,62,91 | L | resolve-docs, F, W |
| publish/resolve-docs.ts:106-225+ | L | resolve-docs, F, 1 |
| publish/revision.ts:17-89+ | L, N fetch :85 | plan, F, per file |
| publish/save-scope.ts:14-51 | L | all, FB, 1 |
| publish/save-send.ts:11-117 | N ls-remote, push; L | send, FB, 1 + retries |
| publish/scoped-docs.ts:20,70 | L | publish-docs, resolve-docs, finish; FB; S |
| publish/snapshot-checkout.ts:21-29 | L | send, FB, 1 |
| publish/snapshot.ts:32-100+ | N ls-remote, fetch; L | 26 + bg, FB, per branch pinned |
| publish/sync-main.ts:27-110 | L (+`pinDefault` :33) | 16 + bg, FB, 1 |
| record/git-history.ts:17-66 | L | all, FB, C |
| record/import-history.ts:18 | L | board + upkeep, FB, 1 |
| record/ref.ts:26-105 | N ls-remote :72, fetch :81, push :45; L | all, FB, 1 batch per read* |

#### runtime, sessions
| File:line | Kind | Reach / waits / cardinality |
|---|---|---|
| runtime/claude/background.ts:7,11 | N `claude --bg`, `--version` | hosts, FB, per worker |
| runtime/claude/cloud-host.ts:24,43 | N `claude --cloud` | hosts, FB, per start or message |
| runtime/claude/installation.ts:52 | P `claude plugin list` | `context --check-hosts`, F, 1 |
| runtime/claude/weekly-limit.ts:43 | N `claude -p /usage`, 20 s | hosts, FB, per Claude home |
| runtime/claude/worker-host.ts:57,58 | P `claude stop`, `rm` | hosts, FB, per worker |
| runtime/codex/cloud-turn.ts:19 | N `codex exec --cloud` | hosts, FB, per turn |
| runtime/codex/daemon.ts:32 | P `codex app-server daemon version` | hosts, FB, per connect |
| runtime/codex/desktop.ts:10,28,30 | P `ps`, `osascript`, `open` | hosts, F, 1 |
| runtime/codex/installation-rpc.ts:35 | W | check-hosts, F, 1 |
| runtime/codex/own-server.ts:13 | P `codex app-server` | hosts, FB, per new thread |
| runtime/codex/probe-rpc.ts:61 | local unix WebSocket | hosts, FB, per connect |
| runtime/write-guard.ts:50 | L | pr, publish-docs, crew, trees and others; FB; 1 |
| sessions/facts.ts:17,31 | L | 19 + bg, FB, 1 |
| sessions/proc-starts.ts:20,68 | P `ps` | 21 + bg, FB, 1 batch |

#### sync, trees, workspaces
| File:line | Kind | Reach / waits / cardinality |
|---|---|---|
| sync/fetch.ts:104,128,147 | N ls-remote, fetch; L | rounds (most commands), pr, crew, page; FB; 1 per round* (cloud commits in batches of 16 then singly) |
| sync/keep-current.ts:94 | L (+gh, observe) | same, FB, 1 per round* |
| sync/left-copies.ts:16-50 | L | edits, crew; FB; per saved copy |
| sync/live-policy.ts:20,26,39 | N ls-remote; L | same as rounds, FB, after new PR data, C* |
| sync/look-soon.ts:39 | S `look-main` | hub-news hooks, finish; B; 1 per minute lease* |
| sync/main-folder.ts:67,73 | N fetch; L | 13 + bg, FB, 1 |
| sync/outgoing-commits.ts:15-47 | L | send, claim, edits, pr; FB; C |
| sync/published-specs.ts:53 | L | crew, sender; FB; 1 |
| sync/read-copies.ts:15,28,31 | N ls-remote, fetch; L | context, claim, edits, finish; F; S |
| sync/restore-edits.ts:21-89+ | L, `worktree add` | edits, F, per copy |
| sync/saved-edits.ts:38-89+ | N push, ls-remote; L | edits, crew, sender; FB; **W with unsaved work** |
| sync/start-documents.ts:27 | S `document-main` | 25 commands + bg, hooks; B; per project* |
| sync/start-sender.ts:15 | S `sender-main` | same, B, per project* |
| trees/acquire.ts:27-70 | L, `worktree add` (+fetch via `pinBranch`) | trees, FB, 1 |
| trees/freshness.ts:26 | L | trees, FB, 1 |
| trees/lane-facts.ts:16 | L | trees, FB, W |
| trees/place-system.ts:48 | N fetch | trees, FB, 1 |
| trees/prune-guard.ts:29,43 | L | trees, FB, per removal |
| trees/prune.ts:141,149,160 | L, N `gh pr list`; merge-base at :225 | trees, FB, **W***, `pinDefault` per spec branch* |
| trees/remove-trees.ts:60 | L | trees, FB, per removal |
| trees/setup.ts:34,37 | L | trees, FB, per new tree |
| workspaces/changes.ts:36-97+ | L status, log, rev-list | all, FB, **W** |
| workspaces/clone-hub.ts:9,15 | L `remote get-url` | all, FB, per hub lookup (wave 0 saw 17) |
| workspaces/folders.ts:46,55,62,74 | L | 14 + bg, FB, **W*** |
| workspaces/left-commits.ts:11,16 | L | trees, FB, W |
| workspaces/list.ts:21 | L `worktree list` | all, FB, 1 per call |
| workspaces/only-copies.ts:30,55 | L | trees, FB, per folder to remove, up to 60 s* |
| workspaces/plan-changes.ts:36 | L | crew, join, plan; FB; W |
| workspaces/process-owner.ts:30 | P `ps` | broad, FB, 1 |
| workspaces/programs-in.ts:15,37 | P `ps`, `lsof` | trees, FB, per folder |
| workspaces/scan.ts:144-152 | W | 14 + bg, FB, **W***, concurrency 8 |
| workspaces/why-folder-stays.ts:28 | L `worktree remove` | trees, FB, per removal |

The detached runners `trees/prune-background.ts:22` (`node:child_process` spawn) and `trees/sweep.ts:24` also start processes. My regex missed `.spawn` there because it is a bare `spawn(`. `prune-background.ts` is in the reach data but not in the line list, so **the true count is 171**. It starts `spec.ts trees prune --auto --wait`, is detached, and `sweep.ts` leases it at most hourly per clone (verified).

#### Shipped non-TS files that start processes
- `/…/hooks/hooks.json`: `bun` hooks on SessionStart, UserPromptSubmit, PostToolUse and Stop. The host waits, with limits of 5 to 10 s.
- `/…/codex-hooks/hooks.json`: `hooks/codex.ts`, limits of 3 to 10 s.
- `/…/skills/spec/SKILL.md:8-44`: three skill hooks, `spec.ts context -` at load, and `cat`.
- `/…/skills/spec/scripts/spec-bump.sh`: `date`, `sed`, `awk`, `mktemp`.
- Six guides also tell the agent to run `git fetch`, `git push` or `gh` itself: `execute.md`, `oversee-crew.md`, `handoff.md`, `babysit.md`, `references/pr-gate.md`, `references/plan-changes.md`. No code check covers those.

#### Reaching outside only through helpers
These have no direct call site but still go to the network:
- **Claims:** `claims/release.ts`, `take-claim.ts`, `remote-joins.ts`; `sync/settle-attempts.ts`, `give-back.ts`, `send.ts`
- **PR actions:** `pr/actions/{hold,merge,open}.ts`, `commands/pr/{status,wait}.ts`
- **Landing on main:** `core/land-spec-field.ts`, `focus/land.ts`, `phases/deployed-land.ts`, `plan/land-banner.ts`, `publish/save.ts`, `publish/bring-main-folder.ts`
- **Crew:** `commands/crew/{cloud-steps,continue,spec-branch,cloud-reader,cloud-ports,observe-board,releasing-crew,prepare-crews}.ts`
- **Others:** `dispatch.ts`, `context/pick-up.ts`, `plan/{board-base,board-upkeep,published-coverage,revision/save,upgrade-send}.ts`, `page/serve.ts`, `sync/{look-main,sender-main,sender-ports}.ts`

### (2) Wiring and bypasses

**Contracts (verified):**
- `core/run.ts:21-27`: `Runner` and `AsyncRunner`, both `run(argv, options)`. `systemRunner` (:54) and `systemAsyncRunner` (:120) add the common-dir shortcut, the off-limits refusal, fsmonitor off, the Apple Git bypass and a 10 s status limit. `limited` (:146) and `runAll` (:166) cap concurrency.
- `core/git.ts:11`: `gitAt(cwd, runner)` gives `Git.run` and `Git.out`.
- `core/git-seams.ts:17-20`: `GitSeams` covers only `recordPorts(git)` and `startSender`. It is applied in `sync/write-ports.ts:9-18` and `record/read.ts:99`. All other Git goes straight through `gitAt`.
- `core/remote-push.ts:13`: `NETWORK` (10 s, no prompt).
- `core/local-git.ts`: `localGit` sets `GIT_ALLOW_PROTOCOL=""` and `GIT_NO_LAZY_FETCH` and refuses non-Git. **This is the closest existing "local only" runner and is the main reuse.** Callers are `board/load.ts`, `commands/list.ts:48` and `commands/local-progress.ts`.
- Ports: `sync/sender-ports.ts:49-105` (sender, work, claim, give-back), `gitRecordPort` and `gitRemotePort`, and `UpkeepPorts` in `sync/keep-current.ts:78-86`. `tests/record-port-contract.ts` and `remote-port-contract.ts` hold the fakes to the same contracts.

**Chain (verified):**
- `spec.ts:8-13` calls `runForSession` (`dispatch.ts:168`), then `publishedOr`, `localProgressOr`, `dispatchForSession` and `run`.
- `codex.ts:17-28` uses the same `runForSession`, building `executionDeps()` and asking `hosts.codex.isHelper`.
- `commands/crew/runtime.ts:5-8` calls `systemCrewDeps` (`crew/deps.ts:46-59`), which is where the system runners are injected.

**Where injection stops:**
- Most `COMMANDS` entries call `run: (dir, args) => xCommand(dir, args)` and fall back to system defaults: doctor, list, board, phase, settings, push, focus, ship, owner, spec-status, record, join, question, card, page, trees, edits, resolve-docs, merge-back (`dispatch.ts:72-133`). `list` and `context` build their own system deps.
- `commands/crew/spec-branch.ts:54,81` use `systemAsyncRunner` although `deps.asyncRunner` is at hand.
- `commands/crew/worker-hosts.ts:34-39` hardcodes the system runners for hosts. `runtime/codex/daemon.ts:14` and `overseer-chat.ts:17` do the same.
- Entry processes build their own: `sync/sender-main.ts`, `sync/look-main.ts`, `plan/upkeep-main.ts`, `commands/document-main.ts`, `page/serve.ts`, the hooks, and `context/claims-here.ts:16`.
- **These bypass `Runner` entirely:** `commands/page.ts:45,115`, `commands/crew/background-ticks.ts:32,80`, `sync/{look-soon,start-sender,start-documents}.ts`, `plan/{upkeep-soon,tidy-later}.ts`, `trees/prune-background.ts:22`, `runtime/codex/{own-server,cloud-turn,probe-rpc}.ts`, `core/run-in-terminal.ts:32`. So a counting or denying runner would not see them.

**Foreground network in `dispatch.ts`:**
- `:145` `bringUpToDate`: a round if the hub is over 15 s old (`sync/bring-up-to-date.ts:5`), PRs over 120 s, waiting up to 5 s on another session's round.
- `keep-current.ts:155-162`: new PR data also runs `recordSeenPrs` and `settlePublished` (another `ls-remote`) in the foreground.
- `--local` and `plan revise` skip it (`:129`).

### (3) Enforcement

#### Enforced today
- **`/…/bunfig.toml`:**
  - `import/no-cycle`.
  - `no-restricted-paths` zones (:8-22): public entries for revision, PR and crew actions; no workflow calls another; pure rules import no adapters; previews cannot import apply or launch.
  - Rules, `plan/ops` and `crew/actions` (:31-44): no `Bun`, `process`, `fetch`, `setTimeout`, clock, random, SQL, Git, `node:fs`, `child_process` or `bun:sqlite`.
  - `plan/revision`, `commands/crew`, `pr/actions` (:53-63): no SQL, Git, sleep and similar.
  - Type-aware promise rules everywhere except tests (:65-71).
- **`tests/runtime-boundaries.test.ts`:** host adapters are not reachable from shared policy. Only adapters build `claude` argv. Only entries import entries. Hub, stores, adapters and sync have reach limits (:136-148). Only `hub/open.ts` imports SQLite (:150). Purity applies through any import.
- **`tests/module-boundaries.test.ts`:** no runtime cycles, pure rules and previews reach no effects, workflows stay apart.
- **`tests/module-graph.ts` and `tests/real-git/scan.ts`:** `loadedBy`, `writtenImports`, `importScanner`. **These are reusable for a deny-by-default test.**
- **`tests/lint-boundaries.test.ts`:** runs real `bun lint` on a temp copy of `bunfig.toml`.
- **`tests/real-git-allowlist.test.ts:48-54`:** an exact-count "list only shrinks" ratchet (`REAL_GIT_CAP = 73`). **This is a ready ratchet pattern.**
- All of these are mandatory in `bun run verify` (`/…/scripts/phase-tests.ts`, `ARCHITECTURE`), which CI runs.

#### Gaps
| Gap | Concrete example |
|---|---|
| A push helper passes the Git ban | `commands/crew/cloud-steps.ts:123` calls `leasePush(git, ref, "", …)` in a restricted folder |
| A renamed receiver with `.run` passes | `const g = gitAt(root, r); g.run(["push"])` or `gitAt(root, r).run(["fetch"])`: the selector (`bunfig.toml:38,59`) matches only an object named `git`, any `.out`, or an array starting `"git"` (inferred from selector) |
| `gh`, `codex`, `claude` argv are unbanned by lint | `runner.run(["gh","api",…])` in `crew/actions` |
| Most folders have no restriction | `crew/kept-work.ts:20,23`, `crew/shared-lane.ts:65`, `commands/*` |
| Injected ports hide reach from the import graph | an action handed a `Runner` or `sendSaved` (`commands/crew/cloud-ports.ts:148`) shows no forbidden import |
| The `codex` argv check is absent | `runtime-boundaries.test.ts:47` matches only `["claude", …`; `:48` only `thread/` and `turn/` strings |
| Argv in a variable | `const bin = "claude"; run([bin])` |
| The hub's "no Git" list is by name | `GIT` (:107) omits `core/run-in-terminal.ts`, which has no imports and spawns; `hub/` may import any `core/` file |
| `Bun.spawn` is banned only in rule, ops and action folders | a new `Bun.spawn(["git", …])` in `commands/` passes |
| Nothing measures cost | no test counts processes or network calls per command, or compares 3 with 300 worktrees |
| Markdown is unchecked | agent instructions to `git push` or `gh` |

#### Custom rules in Bun 1.5.0
- `bun --version` is 1.5.0, matching `bun-types` 1.5.0.
- `/…/node_modules/bun-types/docs/lint/plugins.mdx` and `docs/runtime/bunfig.mdx:537-548`: `[lint] plugins = ["./lint/plugin.js"]` loads ESLint-style plugins, local or npm, without installing `eslint`.
- `bun lint --help` shows `--rules` and `--explain`.
- **Not executed**, since that needs a plugin file.
- JavaScript rules get little type information (`plugins.mdx:232`).
- Gotchas: `lint-boundaries.test.ts:9` copies only `bunfig.toml`, so a plugin path would break it. `/…/scripts/contributor-checks.ts:40-43` lints on edit with a 1.8 s timeout, which plugin load time could strain (inferred).

### (4) How tests replace the outside

| File in `tests/` | What it is | Test files importing it |
|---|---|---|
| `stub-runner.ts` | canned argv-prefix `Runner` and `AsyncRunner`, records calls | 133 |
| `fake-record.ts` | in-memory `RecordPort`, but **the hub is a real SQLite file** (`openHub()`) | 131 |
| `crew-fake-deps.ts` | `CrewDeps` with no Git, canned `claude`, cloud that throws if touched | 42 |
| `fake-remote.ts` | in-memory claim origin with lease rules | 11 |
| `fake-origin.ts` | in-memory shared origin with record, claims and PRs | 9 |
| `fake-ref.ts` | in-memory `RefPort` with offline and lost-reply switches | 2 |
| `fake-github.ts` | fake `gh`, **but Git runs for real** | 1 |
| `hub-fixture.ts` | hub in a temp folder, `synchronous = OFF` | 114 |
| `hub-home.ts` | preload that points `SPEC_HUB` at a temp folder | preloaded |
| `git-repo.ts` | real repositories | 91 |

- **The hub is never in memory in tests.** `hub/open.ts:21-58` always opens a file. `:memory:` appears only for the version check (:34). `openHub` has no seam for another database.
- **Simulator** (`tests/simulator/`): a made-up computer with real rules and actions, `fakeRemote`, fake hosts and fake processes. It defaults to `crewsInMemory` (`computer.ts:585`). `crews-in-hub.ts` runs the same computer on real tables. 10 imports of `hub-fixture`. CI adds a random-seed run.
- **Why real Git is needed:** the adapters build Git argv or parse its output (leases, refs, worktrees, `merge-tree`, ancestry, NUL-separated output). `tests/real-git/allowlist.ts` gives a reason per file, 73 in all, against 567 top-level test files.
- **Guards:** `real-git/sweep-guard.ts` (preload) refuses wide Git runs, `test:fast` puts a tripwire `git` on PATH, and `startSender`, `startLook`, `tidyLater` and `spawnDocuments` do nothing when `NODE_ENV=test`.

### Lessons that apply (`/…/docs/specs/_ledger/`)

- `gotcha-crew-fixtures-must-catch-claude-in-both-runners`: faking only `runner` can start a real `claude --bg`.
- `principle-tests-use-real-git-only-for-code-that-runs-git`: the rule behind the allowlist.
- `gotcha-code-under-test-that-spawns-git-needs-the-isolated-runner`
- `gotcha-fast-crew-tests-use-crew-fake-deps`
- `gotcha-bun-spawn-ignores-later-env-changes`: detached spawns once wrote into the real hub.
- `gotcha-bun-side-effect-cycles`: keep the runtime graph test beside the lint rule.
- `gotcha-bun-scan-imports-needs-the-right-loader-and-no-shebang`: applies to any new graph test.
- `gotcha-runner-stdout-is-decoded-text`: applies to any new runner port that carries bytes.
- `gotcha-apple-git-wrapper-doubles-every-call`
- `gotcha-git-status-glob-pathspec-walks-untracked-dirs` and `gotcha-clean-check-across-worktrees-stats-every-file`: per-worktree status cost.
- `gotcha-workspace-scan-skips-trees-with-no-commits-off-base`: a cached scan must keep this behavior in mind.
- `gotcha-old-senders-discard-refused-ticks` and `gotcha-a-registered-plan-runner-is-queueable`: apply to delivering plan changes in the background. `plan apply` is deliberately not queueable.
- `gotcha-tests-run-from-the-repo-root`, `principle-verify-is-the-gate`
- `gotcha-some-tests-fail-on-a-cloud-machine`: cloud clones lack `origin/HEAD` and `gh` is REST only, which matters for D7.

### Risks to carry into the spec
- **A "background helper only" ban collides with foreground network that must stay.** Claims, cloud starts, merges and releases use the same `NETWORK` helpers as the reads (`record/ref.ts`, `publish/snapshot.ts`, `remote-push.ts`). The split is by caller, so banning by folder will not express it alone (inferred).
- **`NETWORK` passes through `Git`, the same type as local reads.** Nothing in the types tells them apart.
- **`loadSettings` and `clone-hub` run Git on hot paths** (`playbook/settings.ts:80`, `workspaces/clone-hub.ts:9`).
- **Detached processes use `backgroundEnv()`** (`core/background-env.ts`), an allowlist. Any new variable a helper needs has to be added there.
