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
| Silence | Unknown. The ticks look, nudge once, then closes the launch and goes on here by itself | Counted as ended; waiting for a person | A closed launch's branch is no longer read, so a worker that still runs costs tokens, never work |
| Late commits | Each launch has its own branch, and a closed one is no longer read | Pushing to the phase branch; a launch id on every commit | No script can stop a cloud session for certain. A merge or a co-author line would lose the id |
| Its lifecycle | The crew's own: same states, same message slot, same host interface | States of its own beside them; reading an end from Git | Two lifecycles blocked a phase for good on paper. A push after a stop would bring a worker back, and a "done" would free the phase before its tasks are ticked |
| After a stop or a move | The row remembers what the person wanted | Leaving it to the crew | The crew would start the phase on the Mac by itself, first in line |
| A phase that can't go | `cloud: false` in its file | Guessing from its text | The person who plans it knows |
| Work that needs judgement | The cloud worker merges, runs the gates and writes the hand-off before "done" | The crew's scripts | A script can't fix a conflict or a red gate, and the overseer writes no code |
| "Done" | A claim to check: every task named, check results in the note, nothing missing | Trusting it | A wrong tick is worse than a late one |
| States | `parked` and `done` | question, blocked, done | "Park" is the plugin's word already, and a question and a block need the same thing |
| Slots | None of the computer's six, and no limit of their own | Sharing the six; three per computer | Its machine is elsewhere. Anton, 2026-12-23: "You can have unlimited numbers" |
| Names | `Spec-Task`, `Spec-State`, `Spec-Ack`, `Spec-Session`; `--cloud`; `--cloud-workers <n>` | `Worker-Status`; `--cloud <n>` | One prefix to search for. A number beside `--cloud` reads like an id |
| Order | The crew's own rules ship first and alone, a phase by hand, then `--cloud`, then filling by itself. Built side by side where only the release has to wait | All at once; one chain of seven | If the everyday crew breaks, it has one possible cause |
| Ready or not | A file the project names in `cloud.ready` | A CRM path as the default | The plugin knows no project's paths |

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

1. You say it in your own words: "run this in the cloud", "put two in the cloud" (the overseer picks two ready
   phases and names them), "my Mac is struggling, move this to the cloud", "bring it back here", "no more cloud today".
2. The overseer runs `crew launch execute <spec> <phase> --cloud`.
3. The worker builds, checks and pushes after each task.
4. Each tick reads the new commits, checks them, moves the phase branch forward and ticks the tasks.
5. A question goes on the board and into your conversation. Your answer goes to the worker, numbered.
6. At "done" the scripts check it, publish, and free the phase. The PR question comes as always.

## What you see

```
Crew for crm · 2 here · 2 in the cloud · 5 of 6 slots busy on this computer
☁ gift-cards 9.2 · 3 of 5 tasks done · last push 6 min ago
☁ lead-follow-up 4 · needs you: "Keep the old template?" Recommended: yes
  founder-call-booking 1 · working
Weekly Claude limit: 70% used, as of 28 min ago
```

- Started: `In the cloud: gift-cards 9.2 · <link>. Your computer may sleep. Questions and new starts wait until it is awake.`
- Silent, after the nudge failed too: `gift-cards 9.2 went quiet in the cloud, so it goes on here from 3 of 5 tasks.`
- Stopped: `Stopped: gift-cards 9.2, 3 of 5 tasks kept. Anything it pushes later stays on its own branch.`
- The first cloud start on a computer: `Open sessions here with an older plugin have to restart before they can use the board again.`
- Not ready: `This project has no cloud setup yet, so nothing was started there. Start it here instead?`
- A "done" that doesn't hold is between the overseer and the worker. You hear it only when it fails twice, as one question.
- Back from sleep: one summary, not a line per push.

## Edge cases

- **The start got no answer.** The next ticks look for its first push. Nothing after 15 minutes: that launch is closed and the phase starts again.
- **Its machine never comes up.** Claude says "started" before the setup runs. Without a first push it is told to begin after 15 minutes, and closed after 15 more. A crew then sends nobody there by itself for an hour, then one at a time until one begins.
- **An answer got lost.** The next commit must confirm its number. Without that it is sent once more with the same number, then the overseer hears it.
- **The computer sleeps.** Running phases go on and push. Ticks catch up on waking. Nothing new starts, and questions wait.
- **It waits for your answer overnight.** That is not silence. Nothing is nudged or closed.
- **You stop it.** It is told to push and stop, and gets five minutes for it. Then its launch is closed, whatever it does. What it pushed by then is kept, and nothing starts the phase again until you say so.
- **Bring it back.** The same, then a normal worker goes on from everything that was pushed, also half a task.
- **Move a running phase there.** The worker here saves, pushes and hands off, then the phase starts in the cloud from its commits. If that start comes to nothing, the phase waits for your word: never here by itself.
- **Unsaved edits in the phase's folder.** The cloud can't see them, so the start is refused and says where they are.
- **The phase branch moved meanwhile.** Nothing is merged by guess: the worker is told to merge it and push again.
- **A phase needs what the cloud lacks** (a deploy, a tunnel, a real studio's copy): it says `cloud: false` and is refused. Where nobody
  wrote that, the worker parks and says so.
- **A crew with a number** sends each phase to the cloud by itself once. What came back, went quiet or never arrived goes on here. It never waits for the cloud while a worker here is free.
- **The weekly limit** is shared with your computer. It is shown at each start. From 90% no new cloud worker starts by itself. A value that is unknown or older than an hour is asked for first. If nobody knows it then, the crew goes on.
  While it is known to be used up, a quiet worker is not nudged or closed: work goes on after the reset.
- **An older plugin on the same computer** can't read a cloud worker. The first cloud start there stops it from writing, not the release.

## Proof that off means off

A cloud host that throws on every call is wired in, and every launch, tick, wait, retry and takeover without the flag passes.
Start requests for Claude and Codex match saved copies word for word. Existing launch, start, tick and brief tests pass unedited.
