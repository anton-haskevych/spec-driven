---
date: 2026-12-24
phase: 4
slug: launch-in-the-cloud
---

# Phase 4: what the code says, and the working plan

Paths under `skills/spec/tools/`. Written before any code, by reading `commands/crew/launch-worker.ts` down to the host, the tick, the sync and the hub.

## Findings that change the plan

1. **Carrying can't land without the phase's branch on origin.** `crew/land-cloud.ts` fetches `origin/<phase branch>` first and waits for ever when it isn't
   there. A fresh folder's branch never was. So the launch pushes the phase's branch before it cuts the worker's.
2. **A push between carrying and the board read would wake nobody.** `actions/tick.ts` carries first and reads the board, and with it the remote, later. A
   look that saves the tips it finds at the end marks a push as seen that nobody carried. The look has to hold the tips from before the carrying.
3. **"15 minutes over" must be judged by a round, not by the clock.** The tick looks after workers before it syncs. After a night asleep the clock says 15
   minutes are over while the saved tips are from yesterday. `synced.main_at` says when the tips were read. The same for 45 minutes of silence.
4. **A start on its way makes the wait return every two minutes.** `watch-crew.ts:63` looks again after `ANSWERED_BY_MS`, and the coordinator ticks all the time
   while `unanswered` is set. For a cloud start that is 15 minutes, for a message 45.
5. **`hostIn` picks a host without its row**, and a cloud host knows nothing but its row's branch. The two halves can only be joined where the row is
   known: `crew/worker-ports.ts`.
6. **`StartIdentity` has no launch in it**: title and folder are the same for the next try.
7. **A message has no number**, and only the number finds it again (`Spec-Ack`). Carrying writes to the worker already, so from this phase on for real.
8. **`actions/look-after.ts` needs no choice by place.** Looking up a start and taking over from a process that died are the same for both. Only the
   process that launches does more.
9. **Claude Code keeps its state file in `~/.claude.json`, and in `$CLAUDE_CONFIG_DIR/.claude.json` when that is set.** Tried here with 2.1.358.
10. **A hub made new after damage** starts with its own `min_writer`, and `hub/replace.ts:28` copies the old one only when that page can be read.

## The working plan

**The command.** `crew launch execute <spec> <phase> --cloud [--note …]`. `launch-request.ts` reads the flag and refuses it for a babysitter.
`launch-worker.ts` stays the one entry: settle first, first look, and then by place. New `commands/crew/launch-in-cloud.ts`:

1. Refusals, nothing taken: no origin, no `cloud.ready` in settings or its file missing, unsaved edits in the phase's folder (found by its branch among the
   worktrees), a brief that refuses, `admit` tried on a copy.
2. `stopOlderPlugins(hub, now, CLOUD_WRITER)`. When that changed something, one line says so.
3. `admit({ …, host: "claude", cloud: true })`, then the action.
4. Lines: `In the cloud: <spec> <phase> · <link>`, the weekly limit with its age.

**The action** `crew/actions/launch-cloud.ts`, steps read off the row:

| Row | Step | Stops here |
|---|---|---|
| uncertain | look up (shared with `launch.ts`) | |
| starting, of another process | wait, or withdrawn when that one is gone (shared) | |
| no `cwd` | folder, refused with unsaved edits | withdrawn |
| no `claimedAt` | second look, then the claim for `worker.session` | withdrawn, the settle step gives the claim back |
| no `cloud.base` | the phase's branch to origin, its commit is the base | the same |
| else | the worker's branch at `base` (create only), brief, start | the same, and the sweep removes the branch. After the send: uncertain |

**The claim:** `takeOnRemote`, `storeTaken`, then `startHold` (a release that was sealed meanwhile), then `workHere`. A hold withdraws, and the settle step
gives the claim back. An answer that got lost leaves the attempt to the sender. It becomes a claim, and the settle step frees it.

**The host.** `core/run-in-terminal.ts`: `run(argv, { cwd, env, timeoutMs, until })` on `Bun.Terminal`, 200 columns. It ends the program once `until` matches.
`runtime/claude/cloud-host.ts`: `start` through `sendThrough`, from the main folder, `send` without a terminal. The other questions it answers with "only its branch can tell".
`crew/cloud-observer.ts` answers those from the row, the saved tip and the commits. `workerPorts` joins them for a row with `cloud`, from an optional
`pushed(worker)` of the world.

- `find`: a tip that isn't `base` → found, with the id from `Spec-Session` (`cse_x` becomes `session_x`). None in a round that began 15 minutes after the send → absent.
- `list`: parked, done, or something new in the 45 minutes before the last round → recent. Else unread.
- `findSend`: `Spec-Ack` ≥ its number → found. 45 minutes later still not → absent. A push without a confirmation proves nothing: the worker reads messages between turns.
- A start that never came is withdrawn, as a local one is, and the crew's next tick starts the phase on this computer. Not again in the cloud by itself: a session
  that can't push would cost one every 15 minutes.

**Numbers.** `tell` puts `Message <n>` in front for a cloud worker, saves `lastNumber` and the number with the attempt. A message that never arrived gives its number back.

**Sync.** `branches.seen_at` (schema 15). A round also asks for the branches of live cloud workers of the project. The look saves the tip of each of its cloud workers as it was before
the tick, and the wait compares.

**Older plugins.** `WRITER` 3, a new hub starts at 2, the old move keeps asking for 2. A new hub with a cloud row in it goes to 3.

**What people see.** `crew overseer`: `☁ alpha execute 1 · cloud-… · 3 of 5 tasks done · last push 6 min ago · <link>` and `4 of 6 slots busy · 9 in the cloud`.
The board: `☁` before the row, "in the cloud, last push 6m" as its session, `3 in flight · 2 in the cloud` in the head. Without a cloud worker nothing changes.

**Simulator first.** The real action, the real observer and a made-up origin. Events: a cloud launch whose nth call goes wrong, a start that never
arrives, one that pushes first after its launch was closed, silence, an overseer that hands off in between. Must hold: one open worker per phase, wherever; a running
cloud worker has its claim; nothing pushed after closing is on the phase's branch; a claim never outlives its worker.

**Order of commits:** simulator and action · hub and sync · observer · terminal, host, limit · command with claim and branches · wait · what people see · texts.
