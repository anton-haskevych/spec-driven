# Dead workers never block — Design

## Problem

The plugin answers "is anyone still working?" with "can we prove the work was delivered?". The hold is stored for good. The proof that would clear it is temporary, and other actors delete it. Once it is gone, nothing can clear the hold. See the [product brief](product-brief.md) and [wave 1](research/2026-12-21-wave-1-stuck-records.md).

Users are overseer and worker agents in Claude Code and Codex. Anton sees the result: crews keep moving, and a line that reaches him needs a real decision.

## The model

Two questions, answered separately:

```
 records and processes ──► Liveness:  running │ ended (proof) │ unknown (reason)
 board and origin      ──► Delivery:  delivered │ unfinished │ unknown (reason)

                     Liveness
                        │
     running / unknown ─┤► hold only this phase, folder and slot. Look again.
                        │
                 ended ─┴► free the slot, then ask Delivery
                             delivered  ► close
                             unfinished ► make it ready again, same folder
                             unknown    ► dependents wait, everything else goes on
```

**What can hold work:** a reservation, a claim, a lock or a live process. A launch row alone is history.

**Life of one launch**

```
 reserved ──► sent ──► claimed ──► working ──► released
     │          │          │           │           ▲
     └──────────┴──────────┴───────────┴─ ended ───┘
                                          write "replaced", then clear the records
```

A replaced launch never gets its phase back. If its worker wakes up, its next claim, tick, handoff or merge-back is refused.

## Events

Signals are nudges. State is the truth.

| | Examples | If lost | If repeated |
|---|---|---|---|
| Stored fact | `LaunchReplaced` | Written before anything is cleared, so an interrupted pass finishes on the next one | Created once, the repeat changes nothing |
| Signal | file changed, worker exited, slot freed | The 20 s and 60 s timers find it | One more read |

There is no "worker died" event, event bus or event history. A killed worker cannot announce its death. Older installed versions would change state without writing events, so a history would be wrong from its first day.

## Decisions

| Decision | What we chose | Rejected alternative | Why |
|---|---|---|---|
| Who answers "still running?" | One pure function used by every reader | Fix each reader | About 25 readers disagree today. A new reader would invent another answer |
| Store the answer? | Compute it on every read | Save the state with the record | The stored hold is the bug |
| Launch rows | History. They hold nothing by themselves | Prove each old worker dead | 38 of 40 rows have no evidence left. Approved by Anton |
| When a row still holds | The worker list cannot be read, or it is a Codex row with no reservation | Treat every missing worker as gone | An unloaded Codex thread can still be alive in the desktop app |
| Proof for Claude | Job settled, or process gone or replaced by another with a different start time, or both lists read in full and nothing live belongs to it | Saved job state only | A crashed job stays "working" forever |
| Proof for Codex | Its last turn finished and its shutdown was checked | Missing from the loaded list | Unloaded reads as absent |
| Blocked worker with no process | Ended once the process is confirmed gone | Keeps its slot | Nothing can wake it. Narrows an earlier rule. Approved by Anton |
| Late workers | `LaunchReplaced`, one file per launch, created once, found by worker id | A field in the pickup evidence, or `endedLaunchKey` in the reservation | The evidence file is overwritten. The reservation disappears when it is cleared |
| Launches with no saved worker id | Stay held unless the existing unsent proof applies | Pass a launch key through the brief | The plugin knows the caller's session id already. A brief key would not reach old workers |
| Claude ownership | Checked at claim, tick, handoff and merge-back | Claim only | A replaced worker can land work today |
| Clearing records | One settlement step, inside the existing transaction | Let each reader clean up | Two cleaners race |
| Several dead workers | Settle each on its own | Stop the tick on the first failure | One bad case blocks the crew today |
| Work that needs another lane | Check that its commits reached the shared branch, passed to the picker as data | Keep using "row still listed" | That proof disappears when rows stop holding. An earlier decision keeps Git calls out of the picker |
| Locks | Clear when the process and everything it started are gone. New locks also record start time and group in a separate file | Expire by age, or a heartbeat | A sleeping Mac or a long test looks dead |
| Stop hangs | Time limit and monitor bypass on the Git reads used in cleanup | A signal handler that releases locks | Git runs synchronously, so no handler runs while it hangs |
| Counting tries | Count `LaunchReplaced` facts with unchanged progress | A counter in the run file | A counter can drift or count twice |
| Unsaved edits | Stay in the folder. The next worker is told | Copy them to a rescue ref | They are already safe there |
| Recovery | Happens in normal ticks and launches | A repair command | Agents run crews. Nobody repairs by hand |
| `reservations.json` | Stays | One claim taken by the launcher | It is the only guard between sending a worker and its claim |

## Messages

Every line names a next step or says nothing is needed. It prints once, then again only when it changes. These are the shapes. Names and numbers come from the case.

```
Settled: gift-cards execute 4 · worker not running (process gone) · all tasks on origin. Nothing to do.
Ready again: inbox execute 4 · worker not running (last turn finished) · 2 of 5 tasks done · 3 files with unsaved edits in <folder>. The next worker is told. Nothing to do.
Waiting: inbox execute 4 · cannot read the Codex worker list (<reason>). Only this phase waits. Checked again on the next tick. Nothing to do.
Not launched: send-a-sold-gift-card execute 1 · shares 3 files with gift-cards execute 4, still running in run-gift-cards (worker <id>). Tried again when it ends. Nothing to do.
Held: competition-directory execute 5a · waits for 4bb to reach feat/<spec>. Next: spec.ts merge-back <spec> --push from <folder>.
Lock held: <spec> · left by process <pid>, which has ended · process <pid> it started is still running (<command>). Checked again on the next tick. Nothing to do.
Lock cleared: <spec> · left by a stopped cleanup. Nothing to do.
No progress: inbox execute 4 · 2 tries ended with no new commit or task. Not trying again. Last words: "<line>". Next: crew launch execute inbox 4 --note "<what to change>"
```

To a worker that was replaced:

```
Refused: this worker was replaced on inbox execute 4 at 14:10. Stop now and leave your files where they are.
```

To a worker that starts in a folder with unsaved edits:

```
Unsaved edits from an earlier worker: <n> files (<first five paths>). Read them before you change anything. Keep, finish or revert them on purpose.
```

## Edge cases

| Case | Result |
|---|---|
| One job folder or session file is damaged | Only the work it belongs to is unknown. If it cannot be tied to a worker, Claude rows with no reservation hold, and the line names the file |
| The PID now belongs to another process | Different start time means ended. With no saved start time it holds |
| The worker died but a command it started is still writing | Holds until that process ends |
| The plugin stops between writing "replaced" and clearing the row | The next pass finishes it. The worker is refused meanwhile |
| A replaced worker already started a push | It can still land. Its next plugin command is refused |
| The worker is on an older plugin version | It does not know the new refusal. Its reservation and claim still protect the phase until they are cleared |
| A claim from another computer | Still holds. We cannot judge it from here |
| Two crews settle the same launch | One wins the existing compare-and-swap. The other reads again |
| Finished work whose folder is gone | Closed from the board and origin |
| Unfinished work whose folder is gone | Ready again from its published branch, and the next worker is told |
| Origin or the board cannot be read | Delivery is unknown. The slot is free, dependents wait |

## What we do not promise

- Older versions follow the new refusal.
- Every old lock can be proven safe. Some will hold and say why.
- A replaced worker cannot use raw `git push`.
- A deploy or message sent before a worker died is never repeated.
