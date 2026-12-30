---
created: 2026-12-21T22:41:02-08:00
updated: 2026-12-30T02:16:48-08:00
status: done
area: [tools, tests, runtime, crew]
domain: [spec-workflow, runtime-integration]
scope: [improvement, refactor]
specs: [fast-tests, fast-spec-operations, dead-workers-never-block, overseer-continuity]
---

# Slow Git tests and the move to local-first state

## Reconciled 2026-12-30

Checked against main at 2.137.0. Older entries below are history.

- **Local SQLite state:** shipped by `fast-spec-operations` (2.101.0 and 2.102.0, PRs #144 and #145) and `local-first-commands` (PRs #201 to #217). It is one hub per computer, `~/.spec-driven/hub.sqlite`.
- **One adapter for Claude and Codex:** shipped in 2.100.0 (PR #143).
- **Simulator:** shipped in 2.101.0 with `fast-check` (`tests/simulator/`). CI adds new random orders on every run.
- **Fast `list`:** the board reads from the hub. In a project with 551 specs it takes 0.84 s alone and about 2 s when eight run at once.
- **Apple's Git wrapper:** skipped in production too (`core/git-process.ts`).
- **No wide Git sweeps:** now project-wide, in `AGENTS.md` and `_playbook/gates.md`. `bun test` refuses more than three real Git files.
- **Old and new versions together:** an older version stops changing things once a newer one used the hub (`runtime/write-guard.ts`).
- **A claim made offline:** taken here at once. The first one to reach origin keeps it, and the other session is told.
- **Waiting with `overseer-continuity` and `fast-tests`:** settled, both are done.
- **Packaged-author test that failed on main:** not checked by name.

**Where it stands:** built and released. See below.

Labels used below: **measured** (run on December 21), **December audit** (from the `fast-tests` spec), **estimate** (a guess, not yet tested).

## Starting Point

Anton: "We have thousands and thousands and thousands of tests, and they are really slow." His hint: "there somehow is a little related to Git." He asked for a read of the last 24 hours of worker and overseer sessions.

The question grew from "why are the tests slow?" to "why do we need Git in our tests?" to "challenge each of the already written architecture, infrastructure, and design choices fundamentally."

What he wants from the answer: "fundamental directions that would carry the most benefit, that would eliminate most bugs, and speed up the development of the plugin itself significantly."

## Constraints from Anton

| Constraint | His words |
|---|---|
| Works in any repo, including a company's private Git server | "a plug-and-play tool for any repository" |
| Nothing to provision or get through compliance | "I don't need to do any compliance with provisioning, pushing, and stuff like this" |
| Local and remote progress both exist | "we need to keep the local progress and remote progress anyhow" |
| Background sync is fine | "automatic sync every now and then, that could also work" |
| No harness of our own | "Building our own harness is going to be painful" |
| No big rewrite | "We are not talking about one big rewrite that would replace everything" |
| No prototypes | "I don't want to be building prototypes. I want to be shipping incremental improvements" |

## Investigation Log

### 2026-12-21 22:20 — Found: about 2 hours of one worker's evening went to Git tests
The `dead-workers-never-block` phase 1 worker ran 29 `*.git.test.ts` files in one process for 78 minutes before its overseer stepped in. It split them into four parallel runs, which went another 29 minutes, then reran two files. Anton had the run stopped ("is way too long").
- `docs/specs/_playbook/gates.md` already keeps real-Git suites out of commits and handoffs. The worker ran them anyway.
- The new rule, `principle-no-wide-git-sweeps`, exists only in that spec's ledger. Other specs' workers won't see it.
- Several failures came from machine load or old flakes. `crew-parallel` waited on an `fs.watch` event that macOS dropped. The worker replaced it with polling.

### 2026-12-21 22:21 — Root cause: the slow tests start Git thousands of times
- 73 of 719 test files use real Git. The other files run about 5,300 tests in 116 s (measured by the worker).
- **December audit:** Git files took 98.5% of a 5,800 s CI run. Four files took 63%. One traced case started 27,485 Git processes and took 483 s.
- **Measured:** `crew-launch.git.test.ts` started 18,686 Git processes in about 11 minutes and had not finished. 3,945 of them asked for the shared Git folder (`rev-parse --git-common-dir`).
- **Measured:** one small case made 83 Git calls with 38 distinct commands.
- **Measured:** one Git call takes about 22 ms through Apple's `/usr/bin/git` and 8–13 ms calling Xcode's binary directly. Test helpers skip the wrapper (`selectedAppleGit`). Production `core/run.ts` does not.

### 2026-12-21 22:22 — Why Git is in the tests at all
The plugin uses Git as its database: claims, the spec record, worktrees and publishing. The tests check the plugin's code that goes through Git, not Git itself.
- Real Git is needed for a few things: racing claims, a push that fails halfway, cleanup of a worktree with unsaved work.
- Most of the time goes to full workflow replays that mainly check decisions. In-memory fakes already exist for those (`fake-ref.ts`, `fake-record.ts`).
- Question to ask of each big test: what bug would reach Anton if we deleted it?
- Claude's view at this point: keep Git as the database.

### 2026-12-21 22:24 — Clean-sheet answer: nothing knows the truth
Anton asked for a "foolishly, overly ambitious" answer. Claude reversed itself. The facts are spread over Git refs, JSON files, processes and chats, so every command rebuilds the picture and assumes something crashed.
- 94,697 lines of production code and 133,329 lines of tests (measured).
- About 60% of production code sits in files that mention recovery, replay, receipts, retry or pending. This is a loose word search, not a count of recovery code.
- Most recent release titles are about recovery, launch or handoff.
- Proposed: a small online database, an always-on supervisor that starts every worker, plain code for scheduling with AI only for judgment, one core with two host adapters, a simulator, and a throwaway prototype first.

### 2026-12-21 22:29 — Rejected: the online database and the prototype
- Online database: "The reason we chose Git in the first place is that it can be a plug-and-play tool for any repository, whether that's my personal project or whether that's me doing an internship at a company that has its own Git servers that are private."
- Prototype: "I don't want to be building prototypes."
- His alternative: "some kind of local SQLite and some kind of local things that could be synced to the remote."
- The always-on supervisor was not carried into the revised plan. An on-demand local coordinator already exists (`crew/coordinator-process.ts`).

### 2026-12-21 22:30 — Direction proposed: SQLite locally, Git for sync
- One SQLite file inside the repo's `.git` folder, shared by its worktrees. Bun includes SQLite, so there is nothing to install.
- Git carries changes between machines through the existing remote.
- Taking a claim still reaches the remote immediately. Otherwise two machines could take the same phase.
- Nothing in the tools uses SQLite today. State is in JSON files such as `reservations.json`, `slot-queue.json` and 112 `crew-rows-*` files in this repo (about 40 KB in total).

### 2026-12-21 22:30 — Direction proposed: one core, two thin adapters
Claude Code and Codex stay the harnesses. The adapter only translates start, who is running, stop and report. Claude has `claude --bg`, `claude agents` and `claude stop`. Codex goes through its app server.
- `runtime/crew-host.ts` already holds a partial version of this interface.
- `runtime/codex/` has 32,388 lines and `runtime/claude/` has 5,144. The Codex folder has its own planning, review and board code. Shared rules should exist once.
- Anton at 22:32: this "would be awesome."

### 2026-12-21 22:33 — Simulator tried on the real slot code
Anton: "I still don't get the idea of the simulator." So it was run on `allocate` in `crew/slot-queue.ts`, which is already pure logic.
- **Real code:** 1,200,000 random events in 361 ms with no rule broken.
- **A copy broken on purpose in one line:** caught after 1,620 events. "Promised 7 places, only 6 exist", shrunk from 60 steps to 10.
- Rules checked: never promise more places than exist, one queue spot per crew, no queue jumping, no empty place while a crew waits, no spot held by a dead crew.
- 51 test files (414 tests, 9,838 lines) import the slot and reservation modules. That is the area it could shrink, not a count of tests to delete.
- **The catch:** most rules are mixed with file, Git and process checks, as in `crew/reservation-transaction.ts`. Each has to be pulled out first. That is the real work.
- **Its limit:** it cannot prove that Git, Claude or Codex behave. Small real tests stay.
- For real use, `fast-check` was suggested instead of a hand-written version. It has not been evaluated here.

### 2026-12-21 22:33 — SQLite slot race tried
Ten processes competed for 6 places and exactly 6 were taken. One process won all six, so this shows the limit holds but is weak evidence about heavy contention.

### 2026-12-21 22:39 — Anton's pushback: is it only concurrency, or does it fix the waiting?
Anton: "By eliminating the remote, we are just going to address everything on the local layer first, which should take milliseconds." Measured on read commands:

| Command | This repo | CRM |
|---|---|---|
| `ready` | 0.09 s | 0.10 s |
| `status` | 0.16 s | 0.14 s |
| `list` | 3.0 s | 14.5 s |

- He is right that local-first gives most of the speed. Removing the remote alone is not enough.
- In a 14.9 s CRM `list`, the remote was active for 4.2 s and worktree status checks for 6.6 s (26 of them). Other Git calls were active for 5.9 s. These overlap.
- Skipping Apple's wrapper saved 0.5 s here and 0.8 s in CRM. That is less than Claude first implied, so it no longer leads the plan.
- The 5 and 10 second values are limits, not normal waits: 1.5 s for a busy lock, 10 s for the remote, 10 s for a status check, 15 s for a worktree scan.

What SQLite does and doesn't fix:

| Problem | Fixed by SQLite? |
|---|---|
| Lock left behind by a dead process | Yes, it is released automatically |
| Waiting for a lock | Mostly, if no lock is held during a Git call |
| Dead worker still listed as running | No, the adapter has to check |
| Two machines claiming one phase | No, the remote still decides |

### 2026-12-21 23:48 — Rejected: a spec only about loading the board
Anton: "No, brief isn't right. It deviated from my original guidance." He wants "the most impactful spec we could write and do right now that would ensure the reliability and speed of work (including bugs of the plugin and silly timeouts)". Claude had put worker state out of scope, where most of the bugs are. The brief now covers one local record for all live state, one way to talk to Claude and Codex, and rules tested by random failures, shipped in small releases.

### 2026-12-21 23:48 — Found: two more stalls the same evening
- A finished worker counted as working while its idle process stayed open. The coordinator read a different source than `claude agents`, so two answers disagreed (fixed in 2.97.26).
- CRM's Git file monitor could hang any Git command (fixed for the tools in 2.97.27, turned off in CRM by CRM-Dance/crm#1527).

### 2026-12-22 15:47 — Direction: the spec is written
[fast-spec-operations](../specs/fast-spec-operations/CLAUDE.md) now holds the plan: 12 phases in 7 releases. It replaces the proposal below.

Decided by Anton on the way:
- One hub per machine as the central unit, not one per worktree. Sessions and specs must see each other's changes.
- Clean architecture is part of the result: "There are no duplications, there is no different source of truth, and there are no code smells."
- No offline mode: "If you don't have Codex or Claude Code because you don't have an internet connection, you just cannot be developing anything."
- Two people don't work on one spec at once. They hand over through the remote branch, never main.
- Old plugin versions are restarted, not bridged.
- Closing a session is a workflow: handoff, status, documents and journals agree, local cleanup, then one sentence.
- Out: replacing overseers, crews merging their own PRs, warnings about drifting branches.

Corrected on the way: unused code is about 15,100 lines in 133 files that nothing refers to, and about 28,000 once borrowed types move. The first figure of 29,000 mixed the two. The file event service was not overloaded by Git's monitor: it stayed busy after the monitor was off.

## Earlier proposal, replaced by the spec

Each step is a normal release. Except for the measured `list` numbers, every benefit is an **estimate**.

| Order | Change | Main benefit | Rough size |
|---|---|---|---|
| 1 | Local SQLite copy for `/spec list`, refreshed in the background | Daily speed | CRM 14 s → under 1 s |
| 1 | Skip Apple's wrapper and stop repeating Git questions | Commands and tests | `list` 0.5–0.8 s faster (measured, wrapper only). Git-heavy tests maybe 20–30% |
| 2 | Crew slots and worker state in SQLite, rules pulled out and simulated | Reliability | 30–50% fewer stuck-crew bugs. Rule tests from minutes to seconds |
| 3 | Codex features move onto shared code, one per release | Reliability, less code | 20–30% fewer bugs, thousands fewer lines |
| 4 | Progress and notes in SQLite with background Git sync | Speed, simpler state | Not estimated |
| Alongside | Trim the giant Git tests | Development speed | Full run from over an hour to 10–15 minutes |

**Why `list` goes first.** Anton feels it right away, and it is a safe first use of SQLite: a wrong copy can be deleted and rebuilt. `list` would show how old its data is. Claiming and launching would still check live state.

**Main risk.** In step 2, sessions on an older plugin version would still use the old files. The switch has to handle both safely.

## Open Questions
- Does Anton want to start with the fast `/spec list`?
- Does the simulator idea make sense now that it has run on real code?
- How old may `list` data be before it must refresh?
- How do old and new plugin versions share crew state during step 2?
- What happens to a claim made while offline?
- Should `overseer-continuity` and more `fast-tests` work wait? Claude suggested pausing both at 22:24 as part of the prototype plan. Not revisited since.
- `fast-spec-operations` already covers command speed. Should step 1 live there?

## Operational Notes
- Count Git calls: `GIT_TRACE2_EVENT=<absolute file> bun test <file> -t "<case>"`, then count `start` events.
- Compare with and without Apple's wrapper: put the folder of `xcrun -f git` first on `PATH`.
- All timings were taken on a busy Mac (load 14 to over 100). Treat them as rough and repeat them on a quiet machine before claiming a speedup.
- The tracing run of `crew-launch` and `context-stored-runtime` was stopped early because of load, so neither has a full time from this session.

## Adjacent Findings
- The "no wide Git sweeps" rule needs to be project-wide to reach other workers.
- A packaged-author recovery test in the publish commands suite fails 3 of 3 on `main` at `92235c2d`, per the overseer. It was added to `dead-workers-never-block` phase 3.
- `docs/journals/2026-12-20-overseer-coordination-and-command-timeouts.md` covers related timeouts.

## Appendix: the simulator script
Run it next to a copy of `crew/slot-queue.ts` named `real.ts` and a second copy named `broken.ts`, where `let room = free - rows.filter(row => row.offer).length;` becomes `let room = free;`.

```ts
type M = typeof import("./real");
const RUNS=["A","B","C","D"], CAP=6;
type Ev={t:"ask"|"start"|"finish"|"crash"|"wait",run:string};
function rng(seed:number){return()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32}}
const gen=(r:()=>number,n:number):Ev[]=>Array.from({length:n},()=>({t:(["ask","ask","start","finish","crash","wait"] as const)[Math.floor(r()*6)]!,run:RUNS[Math.floor(r()*4)]!}));
function play(m:M,evs:Ev[]):string|undefined{
  let q:any={tail:0,rows:[]},time=0,k=0;const busy:string[]=[];const alive=new Set(RUNS);
  const step=(d?:any)=>{q=m.allocate(q,{boot:"b",time},CAP-busy.length,(r:any)=>alive.has(r.run),d)};
  for(const e of evs){
    if(e.t==="ask"){alive.add(e.run);step({repository:"r",run:e.run,generation:"1",controller:"c",target:"t",key:"k"+k++})}
    else if(e.t==="start"){const w=q.rows.find((r:any)=>r.run===e.run&&r.offer&&r.offer.until>time&&alive.has(r.run));if(w){busy.push(e.run);q={...q,rows:q.rows.filter((r:any)=>r!==w)}}step()}
    else if(e.t==="finish"){const i=busy.indexOf(e.run);if(i>=0)busy.splice(i,1);step()}
    else if(e.t==="crash"){alive.delete(e.run);step()}
    else{time+=50;step()}
    const offers=q.rows.filter((r:any)=>r.offer).length;
    if(busy.length+offers>CAP)return `promised ${busy.length+offers} places, only ${CAP} exist`;
    if(new Set(q.rows.map((r:any)=>r.run)).size!==q.rows.length)return "one crew queued twice";
    const f=q.rows.findIndex((r:any)=>!r.offer);
    if(f>=0&&q.rows.slice(f).some((r:any)=>r.offer))return "someone jumped the queue";
    if(f>=0&&busy.length+offers<CAP)return "a place sits empty while a crew waits";
    if(q.rows.some((r:any)=>!alive.has(r.run)))return "a dead crew still holds a spot";
  }
}
for(const name of ["real","broken"]){
  const m=await import(`./${name}.ts`) as M;const t=performance.now();let events=0,found:any;
  for(let s=1;s<=20000&&!found;s++){const evs=gen(rng(s),60);events+=60;if(play(m,evs))found=evs}
  const ms=performance.now()-t;
  if(found){let small=found as Ev[],ch=true;while(ch){ch=false;for(let i=0;i<small.length;i++){const c=small.filter((_,j)=>j!==i);if(play(m,c)){small=c;ch=true;break}}}
    console.log(name,"BROKE:",play(m,small),"| after",events,"events |",found.length,"->",small.length,"steps:",small.map(e=>e.t+" "+e.run).join(", "))}
  else console.log(name,"OK",events,"events in",Math.round(ms),"ms")
}
```
