# Preflight: crew costs (2026-12-30)

## Findings that change the plan

- **The phase names `list`, `ready` and `board/` first. The largest steady cost is elsewhere.** `crew wait` and the coordinator run `ps` twice every two seconds (`crew/wait-loop.ts:13`, `runtime/claude/workers.ts:49`), for as long as crews exist.
- **"Git processes reading folders" is right, but the cost is threads, not their number.** One `git status` with all threads costs two to eight times the processor time of one thread and saves a tenth of a second (`workspaces/folders.ts:89`).
- **`turnsLater` alone would break recovery** of a folder that couldn't be read (`crew/workspace-overlap.ts`, `tick-crew.ts:194`). The observer has to start the look behind.
- **A memory for `ps` keyed by pid would be wrong,** see the recon. It has to hold "this recorded start was seen running", and nothing else.
- **A count in one test process can lie.** Production ticks are separate processes, so a memory that all eight test crews share would look better than reality. Each gets a runner of its own.

## Canon against the change

- House idiom for "asked once": a wrapper or a memory per runner (`core/ask-origin-once.ts`), nothing global and nothing on disk. Bites: the memory belongs to the runner that was asked.
- SRP: `checkSessionProcesses` judges, so the proof is remembered there and callers stay as they are. Ten callers with an option each would be ten places to get it wrong.
- One thread is now the rule for every folder that `editedFiles` reads. The wrapper `quiet` in `readWaitingFolders` (`shared-look.ts:56`) becomes dead and goes.
- Guard blindness: `one-search.test.ts` counts statuses and not `ps`, and it runs no tick. The new test does both.
- Out of scope: 69 statuses before a start. They are the safety check of #191 and cost 2.6 s of processor time per start. Threads don't change that.

## Amended plan

1. `checkSessionProcesses` remembers a session as running for a minute after `ps` confirmed its recorded start, as long as the pid exists (`probeProcess`). Anything else is asked. Per runner.
2. Crews pass `turnsLater`. `boardObserver` starts the look behind after a look that remembered (`readNow: "nothing"`), for overseers' and background ticks alike. `lookSoon` limits it to one a minute for the project.
3. `editedFiles` uses one thread.
4. `commitsAhead` asks one `rev-list` for all folders and counts in memory.
5. A background tick asks origin's address once (`askOriginOnce` in `tickOnce`).
6. Then profile the commands' own work (about 1 s each) and the loops, and fix what is large.
7. Simulator test with eight crews and a count of Git and `ps`.
8. Measure again, before and after in turns.

## Defaults applied

- A minute for the memory. A pid comes back after about 100,000 new processes.
- A slower single `git status` on an idle Mac (0.1 s) for a third of the processor time.

## Forks for you

None.
