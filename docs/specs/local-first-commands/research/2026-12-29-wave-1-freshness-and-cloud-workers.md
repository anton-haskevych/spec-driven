---
date: 2026-12-29
wave: 1
lens: implementation
slug: freshness-and-cloud-workers
brief: product-brief.md
---

# Recon Wave 1 — Freshness and cloud workers

*Source of record — do not edit. The report of one read-only explorer, whole. What was checked afterwards is in the synthesis of this wave.*

## Recon: freshness and cloud workers

`T` = `skills/spec/tools`. **[V]** means read in code, **[I]** means inferred. Anything untagged is [V]. I edited nothing, ran no `spec.ts`, and ran no tests.

### Facts that most affect the spec

1. **A "refresh" can write to origin.** After reading new PR data, `refresh` runs `settle` (`T/sync/keep-current.ts:157`), which can write and push board changes and calls GitHub. The command that triggered the round waits for it unless it passed `writes: false`. It also starts the senders (`:163`).
2. **Cloud launch does not send unsent board changes first.** It reads the published board. A relevant unsent change for the spec or a producer spec makes it refuse with "unpublished board change #N" (`T/crew/verify-start.ts:85`, `T/crew/publication.ts:26-49`). Any crew command starts the sender but does not wait for it (`T/commands/crew/prepare-crews.ts:39`). This answers wave 0's open question.
3. **Queued documents defer a launch, but other unpublished documents are not sent.** Details in section 3.
4. **A running crew keeps refreshing with no chat open. Nothing restarts that after a reboot** until a crew command runs.
5. **No launch agent, launchd or cron** appears in `tools/` or `scripts/`.

### 1. What starts a refresh or a send

#### The round
`T/sync/keep-current.ts`:
- One round per project runs under lease `sync <project>` (45 s). A dead holder's lease is taken over (`processGone`).
- A problem is not retried for 60 s (`T/sync/rules.ts:6`).
- One need runs at most 3 rounds.
- A hub write that lost its lease is refused.

#### Refresh triggers

| Trigger | When | Waited for? | Freshness asked |
|---|---|---|---|
| `dispatch.ts:145` | Any command with `board` true and no `--local`; look-only commands pass `writes:false` | Yes | 15 s, PRs 120 s; waits 5 s for another session's round (`sync/bring-up-to-date.ts:5-9`) |
| `publish-docs`, `close-check`, `finish` (`dispatch.ts:101,106`; `commands/finish.ts:58`) | Per command | Yes | same |
| Crew board observe (`commands/crew/observe-board.ts:16`) | Tick and launch | Yes | `every:0` or `after:`; waits up to 45 s |
| Cloud carry (`commands/crew/cloud-ports.ts:61`) | A tick with a cloud worker | Yes | 15 s |
| `crew wait`, coordinator (`crew/wait-shared.ts:90`) | Loop | It is the loop | 15 s |
| `pr wait` (`pr/babysit/wait.ts:66`) | Loop | Yes | 15 s |
| Board page (`page/serve.ts:14,60`) | Every 5 s tick while the server lives | Background | 4 s |
| `lookSoon` (`sync/look-soon.ts:23`) | Hooks of a session that follows a spec; last look over 120 s (15 s on reopen), or main docs behind | No, detached (`look-main.ts`). Waits 3 s on reopen or after an away gap (`hooks/hub-news.ts:33-35`) | 10 s, PRs 120 s |
| `finish` safe verdict (`commands/finish.ts:72`) | Spec is due done | No | `look-main` also publishes live status |
| `old-files/ask-remote.ts` | Moving old files | Yes | `after: now`, no PRs, no writes |

- `lookSoon` allows one start per minute (lease `look <project>`). It does nothing under test.
- `refresh` never moves the main folder. Only `current()` does (`keep-current.ts:186`): page, waits and coordinator.
- The hub counts as `live` for 60 s (`record/shared-record.ts:13`). The brief's "30 seconds" is only a proposal; code uses 15 s.

#### Senders (all detached, stdio ignored)

**Board and work sender** (`sync/start-sender.ts`, `sender-main.ts`, `sender.ts`)
- Started by: a saved change (`record/changes-here.ts`), `letLeave` (`sendFirst`, which waits for it), turn end hooks (`sync/turn-ended.ts:18`, every 5 min inside long turns), every refresh with writes, and crew commands.
- One per project: lease `send <project>`, 20 s while starting, then 4 min (`record/sending-turn.ts:20-22`). A dead holder is replaced. A second-version "next" waiter lasts up to 40 min (`sync/wait-for-turn.ts:9`).
- Each send first forces a fresh round (`sync/sender-ports.ts:68`, waits 30 s).
- 10 s between pushes, 60 s after a problem, gives up after 30 failures (`sender.ts:7-10`).
- Ends when nothing is left.
- After a crash or no network, only a later command or hook restarts it.

**Document sender** (`sync/start-documents.ts:7`, `commands/document-main.ts:14`)
- Started by publish-docs, resolve-docs, a deferred start, and every `sendWhatIsLeft`.
- One per project: lease `documents <project>`, 30 min (`publish/delivery.ts`).
- Up to 30 rounds with backoff capped at 60 s, then exits until woken. It also resumes deferred starts.

**Coordinator** (`commands/crew/background-ticks.ts:35`)
- Started only by crew commands (`commands/crew/crew-commands.ts:112`) and `resume-starts.ts:106`. No hook starts it.
- One per machine: lease `coordinator`, 30 s. A newer plugin takes it over.
- Lives while any crew is `running` with a recorded overseer (`crew/crew-store.ts:104`). It does **not** check that the overseer chat is alive.
- Runs each tick in a child process with a 5 min timeout.
- After sleep, its expired lease renews if nobody took it (`hub/lease.ts`). After a crash, the next crew command restarts it.

**Other detached processes:** `plan/tidy-later.ts` (`join --tidy` when a session closes), `plan/upkeep-soon.ts` (plan moves, hourly lease) and `trees/prune-background.ts`. The page server exits after 2 h with no viewer (`page/server.ts:7`).

**With no session open** [V for mechanisms, I for the whole]: refresh continues only if the coordinator or page server is alive. A sender or document sender finishes its queue and exits. Otherwise nothing runs.

**Offline:** git calls time out at 10 s (`core/remote-push.ts:10`). Commands carry on with old hub data. A command can wait several of these timeouts.

### 2. What one round reads

- **Local first** (`openUpkeep`): common dir, origin URL, the worktree list (again in `branches()`, `keep-current.ts:117`), and event and listener pruning.
- **Git half** (`sync/fetch.ts:66-105`):
  - One `ls-remote` for HEAD, the board ref, all claim refs, and every branch that is open in a worktree, shared or used by a cloud worker.
  - At most one `fetch` for missing commits.
  - Local `cat-file` and `log`.
  - Cloud worker commits are not fetched.
  - The list of named refs grows with the number of worktrees (D3).
- **GitHub half**, side by side, only when PRs are old enough (`sync/pulls.ts`):
  - Two `gh pr list` calls (100 items each).
  - At most one `gh api graphql` for unlisted or unsettled numbers (`pr/observe.ts`).
- **Then, if PRs were newly read and writes are allowed:** `recordSeenPrs` (board writes if it sees something) and `settlePublished` (release checks over `gh api`, another `ls-remote`, possible publishes). The call count varies and I did not count it.
- **`current()` only:** follow main, with at most one extra fetch plus local status.

### 3. Cloud worker life

#### Before anything is taken
`commands/crew/launch-worker.ts`:
- **Document gate:** `deferStart` (`:49`, also `start-crew.ts:61` and `launch.ts:62`). If `document_saves` for **this spec** is not landed, the request is saved and resumes after publication. Producer specs are not checked here.
- **Cloud readiness:** the `cloud.ready` file must exist **in the local root folder**, not at the base commit (`cloud-objection.ts:20-22`).
- **Unsaved edits:** `unseenInCloud` refuses uncommitted files in the lane folder, journals excepted (`crew/left-work.ts:24`). Edits in the main checkout are not seen.
- `cloudObjection` (`:46`) also checks origin, a closed branch, and `cloud: false`.

#### Launch order
`crew/actions/launch-cloud.ts:28`, `commands/crew/cloud-steps.ts`:
1. **Folder.** `launch-ports.ts:60` checks `unseenInCloud` again.
2. **Board re-check** after `observe(now)`.
3. **Claim**, pushed directly to origin (`crew/claim-for-worker.ts:37`).
4. **Publish.** Read the board from origin, merge sources, check refs by `ls-remote`, and push the phase branch with the project's push gate (`cloud-steps.ts:65-92`).
5. **Brief.** Built from the published view, not unsent changes (`:138-140`).
6. **Cut** the worker branch with a lease push, then re-read origin and the board (`:116-132`).
7. **Start** `claude --permission-mode auto --cloud <prompt>` (60 s, `runtime/claude/cloud-host.ts:24`), or `codex exec --cloud`.

On origin before start: the claim ref, the phase branch and the worker branch. The brief inlines phase text (at base), notes, overseer instructions, lessons, gates and checks.

**Gotchas:**
- **Stale main on the lane.** `sources` (`:79`) is empty without a shared branch or a merging producer, so `origin/main` is not merged into an existing phase branch. Documents published to main after the lane was cut may be missing for the worker [I; I did not check how `placeWorker` bases folders].
- **Brief read locally.** The "Read first" list, lessons and settings come from the local tree [I that it can differ from the base commit].

#### What the worker can do
`skills/spec/cloud-worker.md`:
- It pushes commits to its own branch and reads and merges origin.
- It may not use plugin commands, open PRs, or push elsewhere.
- It talks through commit trailers: `Spec-Task`, `Spec-State: parked|done` and `Spec-Ack`.

#### Travel paths

| Step | How | Origin or hub |
|---|---|---|
| Notice a push | Round stores `cloud_tips` and `cloud_observations` (`sync/cloud-tips.ts:14`) | Hub |
| Read commits | `cloud-reader.ts:15-40` fetches only missing ones | Hub for tips, direct fetch |
| Land | `crew/land-cloud.ts:26,71`: fetch the phase branch, push the tip, fast-forward the folder | Direct |
| Tick | Phase writer, which saves and then sends | Hub, sender |
| Confirm ticks | `publishedPhases` (`cloud-ports.ts:126`) | Direct |
| Deliver | `deliverPhase`, which publishes docs and merges | Direct |
| Before claim release | `sendSaved` waits for the sender (`:148`) | Waits on send |
| Remove branch | Lease delete (`land-cloud.ts:63`) | Direct |
| Question | Parked commit, then `askOnBoard` (`cloud-board.ts`), or a crew question in the hub | Board or hub |
| Answer | `questionOnBoard` reads the hub including unsent answers | Hub |
| Message or answer out | `claude -p <text> --cloud <id>`; one open message at a time (`cloud-host.ts:43`, `actions/talk-to-cloud.ts`) | Provider, not git |
| Stop | Saved first, "leave now" message, 5 min, up to 5 more to land (`leave-cloud.ts`, `carry-cloud.ts`). Claude cannot confirm a remote stop (`cloud-host.ts:70`) | Hub, provider |
| Hand-off | Last words become a board note; unlanded commits stay on its branch (`deliver-cloud.ts`) | Board |

- Ticks run up to the machine's worker limit at once, with one process per worker (lease `carry <id>`, 30 min). Each step can be repeated.
- **Offline gotcha:** `observedBranches` (`cloud-tips.ts:44-48`) only trusts observations at least as new as the last attempted round. One failed round makes every cloud branch read "no current observation", so nothing is carried.

### 4. Hooks

| Host | Event | Script | Network effect |
|---|---|---|---|
| Claude, plugin (`hooks/hooks.json`) | SessionStart (resume, compact), UserPromptSubmit | `hub-news.ts` | `lookSoon` (not on compact) |
| | PostToolUse, edit tools | `spec-writes.ts` | none |
| | Stop | `unsaved-work.ts` | `noteTurnEnd` starts the sender |
| Claude, skill only (`skills/spec/SKILL.md:6-23`) | PreToolUse | `lesson-recall.ts` | none [I] |
| | PostToolUse | `spec-file-check.ts` | none [I] |
| | PostToolBatch | `after-step.ts` | `lookSoon` and `noteTurnEnd` |
| Codex (`codex-hooks/hooks.json`, all `codex.ts`) | SessionStart (resume), UserPromptSubmit, PostToolUse (all tools), Stop, SessionEnd | | News and `lookSoon` on the first three; `noteTurnEnd` on Stop and long turns; SessionEnd only clears state |

- A brand-new Claude session gets no refresh until its first prompt, because SessionStart does not match `startup`.
- Skill hooks stop firing after a chat is reopened.
- **Cloud worker** [I]: its brief assumes the plugin may be absent. If present, a fresh machine has no hub, so news and sending do nothing (`hooks/hook-hub.ts`, `turn-ended.ts`). The Claude `Stop` hook `unsaved-work.ts` could still block the worker over uncommitted spec docs it wrote.

### 5. After hours of sleep

- **Prompt or reopen:** if the last look is over 1 h old (`look-soon.ts:13,16`), the hook starts a look and waits at most 3 s. It may answer with old data. This only applies to sessions that follow a spec. A coordinator that already ran after wake makes the "away" test false [I].
- **First foreground `crew tick`:** if the last foreground look is over 45 min old (`away-summary.ts:8`), it leads with "Nobody looked for N hours. In the cloud since then:" and each worker's state and task counts (`tick-crew.ts:119`). Background ticks do not move that timestamp (`crew/rules/heard.ts`) or print the line.
- **Background ticks** can carry work and leave `news` for `crew wait`.
- **Silence is measured to the last branch read, not to now** (`crew/rules/cloud-times.ts`).
- **Push time is first-seen time.** `seen_at` is when this Mac first saw the tip (`cloud-tips.ts:21-22`). A push made during the night looks fresh on wake, even if the worker stopped hours ago [I].

**Design reasons:**
- `cloud-workers/design.md:68-76`: one summary after sleep; phases keep pushing; questions and new starts wait; waiting for an answer is not silence.
- `cloud-worker-choice`: the provider is never silently switched.
- `overseer-recovery`: the overseer stays responsible; unclear outcomes are checked before a retry (D10).

### Reusable

- `bringUpToDate` / `openUpkeep` with `Need {every, after, writes}`.
- Hub leases with epochs and `processGone`.
- `sendFirst` / `letLeave` (`plan/send-first.ts`) as "send before going on". Cloud launch does not use it.
- `document_starts` as "start after publication".
- `record.unsent` versus `published` plan views.
- `Freshness` and the `synced` table.
- `cloud_tips` and `cloud_observations`.

### Applicable ledger lessons (`docs/specs/_ledger/`)

- `gotcha-claude-drops-skill-hooks-when-a-chat-is-reopened`: lifelong messages belong in `hooks/hooks.json`.
- `gotcha-claude-prompt-hook-fires-for-everybody`: a prompt hook does not mean a person typed.
- `gotcha-claude-marks-launch-prompts-as-human`: `human` alone does not identify a person.
- `gotcha-hook-payload-cwd-follows-cd`: hook `cwd` is not the project root.
- `gotcha-changed-codex-hooks-stop-the-codex-install`: changing `codex-hooks/hooks.json` blocks the Codex release until Anton approves. Its matcher description is older than the current file.
- `gotcha-old-senders-discard-refused-ticks`: new saved-change kinds must be tried against an old sender.
- `gotcha-snapshot-on-branch-not-on-main-becomes-the-base`: affects any document delivery before a lane push.
- `gotcha-a-real-crew-test-also-runs-its-coordinator` and `gotcha-fast-crew-tests-use-crew-fake-deps`: crew test traps.
- `gotcha-spec-ts-exits-0-on-refusal`: do not chain commands on the exit code.
- `gotcha-git-status-glob-pathspec-walks-untracked-dirs`: relevant to scanning.
- `gotcha-apple-git-wrapper-doubles-every-call`: per-call cost in `core/run`.
- `gotcha-some-tests-fail-on-a-cloud-machine`: cloud Git rewrites addresses, `gh` is REST only there, and there is no `origin/HEAD`.
- `principle-fault-inject-a-gatherer-that-can-say-safe`: applies to `hooks/**`.
- `workaround-test-a-hanging-origin-with-a-blackhole-address`: how to test offline time budgets.
