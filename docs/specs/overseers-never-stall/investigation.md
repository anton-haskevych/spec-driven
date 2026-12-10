---
created: 2026-12-10T15:36:11-08:00
updated: 2026-12-10T15:36:11-08:00
status: active
area: [tools, sub-commands, hooks]
domain: [spec-workflow]
scope: [improvement]
specs: [overseers-never-stall, oversee-crew-spec]
---

# Overseers never stall: waking, fair slots, pause/resume, tab identity

## Starting Point

Anton runs 4–6 overseers at once (`/spec oversee-crew <spec>`, one iTerm tab each), mostly in CRM
(`~/IdeaProjects/crm`). Each launches background `claude --bg` workers; the machine allows 6 execute
workers in total. On 2026-12-09 the studio-media overseer said "Machine is at its limit (6 of 6
execute workers busy with other specs). Waiting for a slot." and Anton asked whether it could
actually notice a freed slot. That opened the whole thread below.

**Where the next agent starts:** the spec `docs/specs/overseers-never-stall/` is in **prep**, product
brief written and pushed (commit `334e6b0`), card **c2** covers it. Prep's one hard stop is open:
**Anton has not yet confirmed the brief.** Next: on his confirmation, run prep Stage 3 (implementation
recon waves), then Stage 5 (craft), then `create` in the same session (prep.md → *Lock and hand off*).
Treat this journal as wave-0 material: the facts under *Verified* are already checked against code.

### Anton's words, verbatim, in order
1. "does the claude code know how to monitor from here or to get a signal that a worker slot freed?" (with a screenshot of the studio-media overseer waiting at 6/6)
2. "Also, I want to make sure that once I run the `/spec oversee ...` the tab in the iterm colors to be yellow and the title becomes `oversee*[spec name]`"
3. "Also, wouldn't it be more reliable to work as a hook or something...? I just want to make sure that we wont be getting fucked up becuase agent forgets to invoke waiting mode or something"
4. "Discuss the architecture, clean layers, no code smells, how to design a codebase that will solve that problem efficiently." + `/persona-council`
5. "Also, before you write anything, I would like to hear your proposal first"
6. "What if I have 5 overseers working each on his own spec?"
7. "That's fine that we would have six slots allocated for all of them. I just want to make sure that they will be able to pause, resume, and reclaim each of the available slots sufficiently." (quoted on card c2)
8. Pasted feedback from a finished overseer session (payment-plan-lessons-that-count): three plugin gaps — (a) no PR straight to main mid-run (ship-alone groups fixed at `crew start`); (b) "No plain wait: crew wait refuses to run without session ids, so while the machine was full the overseer had to wait on other specs' sessions"; (c) "workers report 'say if wrong N' in their handoff, but the N calls themselves aren't written anywhere I could find."
9. "okay, so lets rank the most impactful issues that we have here and how to address them at root" + `/persona-council`
10. `/spec prep` (no name; this session named it `overseers-never-stall`)

## Requirements (what Anton asked for, distilled)
- An overseer must not depend on the model remembering to wait (his #3). Prefer a hook / harness mechanism.
- A crew must be able to wait, pause, resume and **reclaim** slots "sufficiently" with 5–6 overseers sharing 6 slots (#6, #7). Six slots total is fine; no cap raise.
- Overseer tab: colored and titled `oversee*<spec>` when `/spec oversee-crew <spec>` runs (#2). Color: he said yellow; see open items.
- Proposal before any code (#5). Agentic-only: Anton never runs plugin scripts; a plain session with no `/spec` must cost ~nothing (global CLAUDE.md → spec-driven).

## Investigation Log

### 2026-12-09 ~18:56 — Found: the overseer improvised its wait
`ps` showed the studio-media overseer running `spec.ts crew wait fd64fa90 4c04ae5d b2136bdb ecd42b3d cfaff5c5 5649dc25`, i.e. the six *other* specs' worker ids, because its own run had none. It works by luck; nothing in `oversee-crew.md` says to do it.

### 2026-12-09 — Found: `crew wait` refuses an empty id list
`skills/spec/tools/commands/crew/wait.ts` → `parseWaitArgs`: `if (ids.length === 0) return usage`. Exits only on a roster change of the given ids, a gone id, or the 30-min heartbeat (`--timeout 30m`, `--interval 20s`). `oversee-crew.md` §7 *Ticks* row `Machine full: <n> of 6` says "nothing; a later tick fills the slot", but nothing triggers that tick for a 0-worker crew.

### 2026-12-09 — Found: the owning crew wins the race for a freed slot
`tools/commands/crew/tick.ts` → `fillSlots`: relaunches (`next same phase`) launch even on a full machine (test "a relaunch goes even on a full machine"); fresh picks are capped by `machineFree(machineBusy + relaunches.length)`. The crew whose worker just finished ticks immediately and refills; a waiting crew in another tab polls every 20 s and usually loses.

### 2026-12-09 — Rejected: building before a proposal — "before you write anything, I would like to hear your proposal first"
I had started a per-repo draft (`machine-wait` frontmatter marker + `hungryCrews()` yield in tick). Stopped. The draft diff is saved at `docs/specs/overseers-never-stall/research/2026-12-10-draft-per-repo-yield.patch` and reverted from the tree; the council (below) rejected its shape.

### 2026-12-09 — Design council (Linus, SpaceX FSW, scheduler engineer, DX, operator persona)
All five: the model must not own the loop; a per-repo marker is wrong because the 6-worker limit is machine-wide (crews in other repos are invisible); a slot "held for" a crew must expire or it can sit empty forever (4 of 5 named this as the thing that bites). Agreed shape:
- `crew wait` keyed on the run, not ids (watches the crew's workers + a free machine slot); every exit prints one `wake:` line.
- The harness starts the wait (`asyncRewake` hook), with a Stop-hook guard as fallback; one wait per session via a pid/lock file (check pid + proc start, `sessions/proc-starts.ts`).
- One machine-wide queue under `~/.claude/…`: leased tickets renewed by the live wait (~60 s expiry), fewest running workers first then oldest; admission under one lock + a ~2 min "just launched" ledger (a new `--bg` worker isn't "working" in `claude agents` yet).
- Only the head of the queue is woken by a free slot (no thundering herd).
- Title via a hook returning `sessionTitle` on the `/spec oversee-crew` prompt; color via iTerm OSC 6 written to the tab's tty at `crew start`, reset when the run finishes.
- Names/layers (DX): pure rules in `crew/slot-queue.ts` behind a port; hook in `hooks/oversee-wait.ts`; tab in `launch/tab.ts` behind a `TabPort`; keep `crew/machine.ts` pure counting; one vocabulary.
- Operator persona: waiting must look different from stuck ("6/6 busy, 2nd in line" vs red "stuck"); yellow blurs with iTerm's own busy tint; wants an "urgent goes first" override (deferred).

### 2026-12-10 — Direction: pause / resume / reclaim walk-through (Anton's #7)
Gaps found in today's §6 flow (`oversee-crew.md` §6 *Pause, resume, rotate*):
1. Resume launches the stood-down phases by hand with `crew launch execute` → refused on a full machine and outside any fairness. Fix: resume goes through the tick.
2. "next same phase" relaunch keeps its slot past the line. Fix: same admission rule as everyone.
3. A stalled overseer (wait died) is invisible. Council later rejected peer-nudging; the lease expiry + visible state cover it.
Pause: `crew tick --no-launch` must also drop the crew's ticket. Waiting-on-Anton overseers keep their wait, so they keep their turn.

### 2026-12-10 — Ranking council (6 personas, rank mode) — scoreboard
Brief used: `research/2026-12-10-council-rank-brief.md` in the spec folder (15 issues, 15 candidate root fixes T1–T15). Average rank, lower = more impact:

| # | Issue | Avg |
|---|---|---|
| 1 | Waiting depends on the model remembering | 1.0 (all six #1) |
| 2 | `crew wait` needs worker ids | 3.0 |
| 6 | Stalled overseer invisible | 3.8 |
| 3 | Slot starvation, blind across repos | 4.8 |
| 13 | Overseers die with the terminal | 4.8 |
| 9 | "Say if wrong" text lost | 7.5 |
| 4 | Launch race (7/6) | 7.8 |
| 5 | Worker stuck on a prompt holds its slot | 8.0 |
| 7 | Resume bypasses the tick | 8.3 |
| 12 | Waiting vs stuck look the same | 8.8 |
| 8 | Relaunch jumps the line | 9.0 |
| 10 | No mid-run ship-alone PR group | 11.5 |
| 11/15/14 | Tab look · thundering herd · polling cost | 13.3 / 13.3 / 14.8 |

Root fix votes (yes of 6): T1 run-keyed wait 6 · T3 Stop guard 6 · T6 one launch path 6 · T9 say-if-wrong text 6 · T11 tab 6 · T15 state line 6 · T2 asyncRewake 5 (all "spike first") · T4 machine queue 5 · T5 lock+ledger 5 · T12 head-only wake 5 · T7 stop stuck worker 4 (+2 "flag only") · T10 mid-run ship-alone yes-but-later · T14 overseers as `--bg` sessions: later, after T2 · **T8 peer nudge 0 · T13 read `~/.claude/sessions` files 1** (cut).
Root under the roots (5 of 6): nothing on the machine owns slot state and crew liveness; it lives in model memory, per-repo run files and 20 s snapshots. Fix: one machine-wide crew registry under one lock; the live wait writes its lease; admission, fairness and the status line read it.
Dissent: the value-first staff engineer would cut T4/T5/T2/T14 and just move the yield state to `~/.claude`. I kept the registry (5 of 6, and it removes the shared root).

### 2026-12-10 — Direction: proposed ship order (not yet approved by Anton)
1. T3 Stop-hook guard + T1 run-keyed wait — stops silent stalls today (S).
2. T9 say-if-wrong text into `[handoff]` commit body (S) — **now out of the spec's scope** (see brief); file as an idea.
3. Machine-wide crew registry: T4 + T5 + T6 + T12 as one change (M). Deletes the relaunch special case and the draft `hungryCrews`.
4. T15 + T11 state line + tab, read from the registry (S).
5. T7 stuck worker: stop after 30 min, keep the conversation, re-queue the phase.
6. Spike T2 (`asyncRewake` on Stop), then T14 (overseers as background sessions, tab = `claude attach` view).
7. T10 mid-run ship-alone group — **out of scope** (see brief); existing backlog idea item 6 covers it.

### 2026-12-10 14:06 — Spec prepped to the brief stop
`docs/specs/overseers-never-stall/` created: stub `CLAUDE.md` (status prep, `related: oversee-crew-spec`), `product-brief.md`, card c2. Pushed to main (`334e6b0`); close-check: safe.

## Open items for the next agent
- **Brief confirmation** (prep's hard stop). Do not fan out recon before Anton confirms.
- **Tab color:** Anton said yellow; I recommended teal because iTerm already tints busy tabs yellow (OSC 7501 status). Unanswered.
- **Stuck-worker policy:** my recommendation = stop after 30 min and re-queue; 2 of 6 council voices preferred "stop counting it busy + tell Anton". Unanswered.
- **Ship order:** proposed above; Anton hasn't said go.
- **File two ideas** once the brief is confirmed: (a) keep workers' "say if wrong" text (`[handoff]` commit body; tick prints it); (b) mid-run ship-alone PR group (also item 6 of `docs/specs/_backlog/one-spec-crew-gaps-from-available-visits.md`; with the board on, ideas are cards: `spec.ts card add … --commitment idea`).
- **Step-0 spike (before building the wake):** prove (1) an `asyncRewake` command hook works on **Stop** and survives a >30 min run (hook `timeout` must exceed the 30-min heartbeat), (2) a hook's `sessionTitle` sets the iTerm tab title and Claude Code doesn't overwrite it, (3) OSC 6 tab color survives `~/.claude/hooks/terminal/tab-status/watcher.ts` (it writes OSC 7501 to sessions with `nameSource: "user"`, which a `sessionTitle` rename may cause), (4) for T14: hooks fire in `claude --bg` sessions and `claude attach` works as a view.

## Verified (code facts, spec-driven 2.70.4)
- Machine limit: `skills/spec/tools/crew/machine.ts` — `MACHINE_WORKERS = 6`; `machineWorkers()` counts agents whose state is `working` **or `blocked`** and whose title parses as `<spec> execute <phase>` (so a worker blocked on a prompt holds a slot). Done workers hold none.
- `crew launch` refuses at the limit: `tools/commands/crew/launch-session.ts:78-86` (`launch: <n> of 6 machine workers busy; nothing launched`); a relaunch skips the check.
- Tick: `tools/commands/crew/tick.ts` — `crewTick` → `closeOutLaunched` → `fillSlots` (relaunches first, then fresh picks capped by machine free; prints `Machine full: <busy> of 6`). Ports: `tools/commands/crew/tick-ports.ts` (`systemTickPorts`). Tests: `tests/crew-tick-machine.test.ts`, `tests/crew-tick-fast.ts` (fake ports), `tests/crew-tick.git.test.ts`.
- Run file: `<git-common-dir>/spec-board/crew/run.md` (board) / `run-<spec>.md`; format and writers in `tools/crew/run-state.ts`; store/listing in `tools/crew/deps.ts` (`runFileStore`, `listRunFiles`); open spec runs in `tools/crew/scope.ts` (`openSpecRuns`). Per-clone, not per-machine.
- Overseer identity: `crew start` records `overseer: $CLAUDE_CODE_SESSION_ID` (`tools/sessions/own.ts`, `tools/commands/crew/overseer.ts`); takeover logic `tools/crew/overseer.ts` (`whoseRun`, follows a parked tab's job id).
- Roster: `tools/sessions/agents.ts` (`claude agents --json --all`, every repo on the machine); `tools/crew/roster.ts` (snapshot/change lines for `crew wait`); poll helper `tools/pr/babysit/poll.ts` (`pollUntil`, injectable clock; `tests/fake-clock.ts`).
- Existing Stop hook pattern: `tools/hooks/unsaved-work.ts` (pure `unsavedResponse`, fail-open main, `stop_hook_active` respected, per-session memory in tmp). Plugin-wide hooks: `hooks/hooks.json` (pinned by `tests/plugin-hooks-wiring.test.ts`: only PostToolUse + Stop today). Skill-scoped hooks: `skills/spec/SKILL.md` frontmatter (pinned by `tests/skill-hook-wiring.test.ts`); they exist only after `/spec` runs in the session.
- Crew line: `skills/spec/handoff.md` ~L200–207 (`Crew: needs you <n> · say if wrong <n> · …`); parsed in `tools/crew/crew-line.ts`; tick prints `Say if wrong: <spec> <phase> lists <n> in its handoff` (`tools/crew/tick-step.ts:44`) — the text itself is never persisted.
- Ship-alone groups: chosen only at `crew start --spec … --ship-alone` (`tools/commands/crew/overseer.ts` → `shipAloneGroups`), frozen once the branch exists (`oversee-crew.md` §7 *Start* step 5).
- Overseer docs: `skills/spec/oversee-crew.md` §3 *Wait and act* (the model starts `crew wait <every ## Launched id>`), §6 *Pause, resume, rotate*, §7 *One spec* (+ *Ticks* table). SKILL.md → *Tools* → *Crew* summarises every crew command.
- iTerm launch: `tools/launch/terminal.ts` (`iTermScript` writes into the created session, finds the tab by session id); ledger `docs/specs/_ledger/gotcha-iterm-scripting-writes-to-whatever-tab-is-in-front.md` ("a scripted session `name` doesn't stick: the shell's title replaces it").

## Operational Notes
- Bash tool env in a session has `CLAUDE_CODE_SESSION_ID`, `CLAUDE_PID` (the `claude` process; its tty via `ps -o tty= -p $CLAUDE_PID`), `ITERM_SESSION_ID`, `TERM_SESSION_ID`.
- `~/.claude/sessions/<pid>.json`: `sessionId`, `kind` (`interactive` | `bg`), `name`, `nameSource` (`auto` | `peer` | `user`), `status` (`busy` | `idle` | `shell` = idle with a background shell | `waiting`), `jobId` for bg. Undocumented internal format: the council rejected reading it in product code.
- Claude Code hook facts (claude-code-guide agent, docs at code.claude.com/docs/en/hooks.md, 2026-12-09): Stop `{"decision":"block","reason":…}` continues the model; `stop_hook_active` true while continuing; cap of 8 consecutive blocks (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`), reset by any tool call; Stop input also has `background_tasks` and `session_crons` (shape unconfirmed). `asyncRewake: true` on a command hook runs it in the background and wakes Claude on exit 2 even when idle (stderr/stdout shown as a system reminder; `timeout` still enforced). `hookSpecificOutput.sessionTitle` on `UserPromptSubmit` / `SessionStart` = `/rename`. `terminalSequence` output accepts OSC 0/1/2 only (not OSC 6). `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` stops auto-titling (and status reports).
- iTerm tab color escape: `ESC ]6;1;bg;red;brightness;N BEL` (+ green, blue); reset `ESC ]6;1;bg;*;default BEL`. Write to `/dev/<tty>` like the tab-status watcher does (`~/.claude/hooks/terminal/tab-status/watcher.ts`, `mirror.ts`).
- Hooks reference for building/testing hooks: `~/.claude/hooks/REFERENCE.md`.
- Never read a background agent's `.output` file (full JSONL transcript).

## Adjacent Findings
- 2026-12-09 23:40 and 2026-12-10 12:56: another session ran `pkill -f cat`, SIGTERMing iTerm and every tab, so every overseer died; background workers and run files survived. A kill guard now blocks it (`~/.claude/hooks/pre-tool-use/bash/guards/kill/`). This is why issue #13 (overseers die with the terminal) ranked high.
- Several overseers ran mixed plugin versions at once (2.70.3 and 2.70.4 paths in `ps`); `crew tick` already prints `Stale tools:` for this.
- Existing backlog ideas touching the crew: `docs/specs/_backlog/one-spec-crew-gaps-from-available-visits.md` (7 gaps; #6 = ship-alone frozen at start) and `docs/specs/_backlog/launch-oversee-crew.md` (`spec.ts launch` can't open an overseer). The latter matters for T14 (who starts a background overseer).
- `docs/specs/oversee-crew-spec/` (status active, 5/6; phase 6 CRM adoption open) built the current overseer; this spec is `related` to it.
