# Cloud Workers: Design

## Problem

A computer has six worker slots, and Anton's Mac struggles past three or four. Claude's cloud gives each session its own
machine. But a cloud session can only push branches: it can't take a claim, tick the board or open a PR, and no script can
ask whether it is still working. Started like a normal worker, it would finish its phase, the crew would see "0 of 5 tasks
done", and start the same phase again.

## Decisions

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Opt-in | `--cloud` on one launch. Later a number of cloud workers for one crew. No setting turns it on | A project setting; choosing the cloud when the Mac is full | Anton: not forced, not default |
| What a cloud worker is | A Claude worker whose *place* is the cloud | A third kind beside Claude and Codex | 63 lines compare against "claude" or "codex", 20 in crew code, and several treat "not Claude" as Codex |
| How it reports | Notes in its commit messages | A status file; asking the session | Git is the one thing both sides reach. It survives both machines and costs no tokens. A file can't name its own commit |
| Who ticks, claims, publishes | The crew's own scripts on the computer | A helper session per cloud worker; the overseer by hand | A helper costs memory and limit. The overseer may not push in a worker's folder |
| Silence | Unknown. The phase stays taken, and the overseer looks once | Counted as ended | Ended means "start it again", beside a worker that may still run |
| Late commits | Each launch has its own id and branch. Notes with another id are ignored | Pushing to the phase branch | No script can stop a cloud session for certain |
| "Done" | A claim to check: every task named, check results in the note, nothing missing | Trusting it | A wrong tick is worse than a late one |
| States | `parked` and `done` | question, blocked, done | "Park" is the plugin's word already, and a question and a block need the same thing |
| Slots | None of the computer's six. A limit of its own, three | Sharing the six | Its machine is elsewhere |
| Names | `Spec-Launch`, `Spec-Task`, `Spec-State`, `Spec-Ack`; `--cloud`; `--cloud-workers <n>` | `Worker-Status`; `--cloud <n>` | One prefix to search for. A number beside `--cloud` reads like an id |
| Order | A phase by hand first, then `--cloud`, then filling by itself | All at once | All four reviewers asked for it |

## The flow

```
You ── "run 9.2 in the cloud" ──► Overseer (your computer)
                                    │ claim, own branch, brief, start
                                    ▼
                               Cloud worker ── commits with notes ──► origin
                                    ▲                                   │
     your answer ◄─ asks you ─ Overseer ◄── crew tick reads the notes ──┘
                                    │
                         ticks the board · publishes · frees the phase
```

1. You say it in your own words: "run this in the cloud", "put two in the cloud", "bring it back here".
2. The overseer runs `crew launch execute <spec> <phase> --cloud`.
3. The worker builds, checks and pushes after each task.
4. Each tick reads the new commits, checks them, moves the phase branch forward and ticks the tasks.
5. A question goes on the board and into your conversation. Your answer goes to the worker, numbered.
6. At "done" the scripts check it, publish, and free the phase. The PR question comes as always.

## What you see

```
Crew for crm · 2 here · 2 in the cloud (limit 3)
☁ gift-cards 9.2 · step 3 of 5 · last push 6 min ago
☁ lead-follow-up 4 · needs you: "Keep the old template?" Recommended: yes
  founder-call-booking 1 · working
Weekly Claude limit: 70% used, as of 28 min ago
```

- Started: `In the cloud: gift-cards 9.2 · <link>. Your computer may sleep; new ones start only while it is awake.`
- Silent: `Silent: gift-cards 9.2 has not pushed for 45 min. Its phase stays taken. Look at it once: <link>`
- Refused: `gift-cards 9.2 says done, but task 9.2.4 has no commit. Told it.`
- Not ready: `This project has no cloud setup, so nothing was started there. Start it here instead?`
- Back from sleep: one summary, not a line per push.

## Edge cases

- **The start got no answer.** Uncertain, like any start: the next tick looks for its first push. It is never started twice.
- **An answer got lost.** The next commit must confirm its number. Without that the overseer hears it and sends it once more.
- **The computer sleeps.** Running phases go on and push. Ticks catch up on waking. Nothing new starts.
- **You stop it.** It is told to push and stop, its launch is closed, and its later commits are ignored. What was accepted stays.
- **Bring it back.** The same, then a normal worker goes on from the last accepted commit.
- **The phase branch moved meanwhile.** Nothing is merged by guess: the worker is told to merge it and push again.
- **A phase needs what the cloud lacks** (a deploy, a tunnel, a real studio's copy): the worker parks and says so.
- **The weekly limit** is shared with your computer. It is shown at each start. From 90% no new cloud worker starts by itself.
- **An older plugin on the same computer** can't read a cloud worker: the release raises the oldest version allowed to write.

## Proof that off means off

A cloud host that throws on every call is wired in, and every launch, tick, wait, retry and takeover without the flag passes.
Start requests for Claude and Codex match saved copies word for word. Existing crew tests pass unedited.
