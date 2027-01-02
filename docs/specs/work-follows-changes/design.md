# Work follows changes

## The problem

On 2026-12-31 about 30 copies of one background job ran side by side and the Mac reached load 187. PR #224 lets one run at a time. That was relief: each one still checks everything.

The job puts onto the board what GitHub decided: this PR merged, so this phase shipped. The work is small. The time goes to asking Git again for what was known.

| Step, on the CRM board | Today | Healthy? |
|---|---|---|
| Read one thing from the hub | 0.008 ms | yes |
| Work out the state of all 156 specs | 41 ms | yes |
| Ask GitHub whether the board moved | 857 ms, waiting | yes |
| Start one Git | 13 ms | over 1,000 reads of the hub |
| One check with nothing to do | 2,280 ms, 141 Git processes | **no** |

**The sick layer is the store.** The hub keeps facts (documents, PRs, events). It doesn't keep what Git said about them, so the check asks again on a clock, and every board load does the same. In 24 hours only 310 of 2,880 half minutes had a change, and one write to the board touches 1.06 specs on average.

## The rule

> **What Git said once and can't change is kept, and nobody asks it again. What follows from it is worked out in memory, by one process, when something moved.**

"This commit is in that PR" stays true. "This phase shipped" doesn't have to: a new task, a new wait or a changed rule can turn it. So we keep the first and work out the second. That costs 75 ms for the whole board, and one Git costs 13.

Two computers reach the same result on their own, and the board's record is where they meet.

## How it runs

```text
 you · a teammate · GitHub
          │ a fact changes: a PR, a board document, main, a claim
          ▼
   the hub stores it                                      as today
          │
          ▼
   has anything moved, or has a time come?                ~0.6 ms
          │ no ──► stop. No process starts
          ▼ yes: take the turn in the same step
   ONE process judges the whole board in memory           ~75 ms
          │ it needs an answer of Git ──► kept? read it
          │                               new?  ask once, and keep it
          ▼
   write to the board what is new. A retry uses kept answers only
          │
          ▼
   note how it ended, and when time alone could change something
          │
          ▼
   board loads work it out from the same kept answers, and ask Git nothing
```

Details: [Git's answers](technical.md#gits-answers) and [has anything moved](technical.md#has-anything-moved).

## Decisions

| Decision | What we chose | Rejected | Why |
|---|---|---|---|
| What is remembered | Facts from Git that can't change. Anton, 2027-01-01: "facts. Lock it in" | A conclusion per spec, "this shipped", with a stamp of all it depends on | A conclusion can go stale. It needs every input, an expiry, rows per version, and a way to know that it still holds. Three of those were wrong in the first draft. [Both sides](ledger/decision-what-the-check-remembers.md) |
| | | | The price: each change goes through the whole board in memory. That part grows with the board |
| How a change is noticed | Compare one stamp of the project, 0.6 ms | A list of specs to check, filled when something changes (the seed's idea) | A list loses work when a process dies, a write is refused or an older version writes without it |
| | | Keep the full check on a clock, less often | It only hides the cost, and releases show later |
| Where answers live | A new hub table | A column in `release_checks` | 2.140 replaces those rows whole and would empty the column |
| An answer that read main | Kept with main's tip. When main moved on, one question carries every "yes" along, and a "no" is asked again. After a rewritten main both are asked again | Keep "yes" for good | A push with force can take a merge back. What main doesn't have today it can have tomorrow |
| "Unknown" | Never kept, and never "no" | Treat a failed Git as "no", as three places do today | A slow moment of the Mac would become "can't be proven" |
| Who starts the check | The first reader that finds work in the hub, in one step with noting for which read of the PRs it starts one. The process takes its turn itself | Each reader that sees the news | 8 readers started 8 processes for one read |
| | | A process that always runs | The turn already gives one owner, and nothing has to be kept alive |
| How a settle ends | It has to say when to look again. Nothing open: after a day | A default of a day | A forgotten cause would get the longest pause |
| Time | Each waiting answer says when to look again. Stuck ones are asked less and less, at most an hour apart | All of them with every read of the PRs | Releases that failed on 2026-12-26 were still asked about on 2026-12-31 |
| Two versions of the plugin | They share the answers. Each judges the board once by its own rules | One row for all | Each would find the other's row wrong and start again, in turns |
| What to ask | Judge, and ask when a question comes up | A separate list of what to ask beforehand | The list would be a second copy of the rules of proof |
| A forgotten input | The board is judged again after a day | Never | The stamp of the project can't notice what nobody put into it |
| Retries | Kept answers only | More tries, longer pauses | The board moved while a plan asked Git, so it started over |
| Board loads | Work it out from kept answers | Ask Git on their own, as today | It is the same work, in the foreground |
| A job that runs too long | After a minute it asks nothing more and writes what is proven. Each Git call has a limit | A parent that kills it | The starter ends before the job does. Every answer is kept at once |

## What people and agents read

| When | Words |
|---|---|
| The check couldn't finish a spec, and couldn't at its second try either | `Couldn't check whether <spec> shipped: <why>. Trying again at <time>. Nothing for you to do.` |
| GitHub or the board can't be reached | The line of today (`silenceLine`), and no second one |
| A PR merged and the check hasn't seen it yet, or couldn't read something | What an overseer reads today: `PR #7 of <spec> merged and a phase waits for it. A normal crew tick records it`. Never the advice to clear the wait |
| A merge can't be proven and nobody waits for it | Nothing new. The release line of its phase gives the reason, as today |
| A backlog isn't done after a minute, or a spec failed once | Nothing. The next start goes on |
| Everything is fine | Nothing |

`<why>` is one of a fixed list: `GitHub didn't answer in time`, `Git took too long`, `Git couldn't read the history`, `the board refused the change`. The raw error stays in the hub. Several specs with one reason are one line. It is said once per spec and reason, only while the next try is ahead: under a context pack, `list` and `board`, and in the tick of an overseer, which follows each wait. A wait isn't ended for it, because nobody has anything to do. Words like stamp, kept and judged never reach a person.

## Edge cases

- **A teammate or a cloud worker changes the board.** The board's tip moves, so the stamp differs.
- **Another spec starts to wait for this one.** The whole board is judged, so the old merge is looked at too.
- **The process dies.** Its answers are kept and its row isn't written, so the next one goes on. The turn is free once the process is gone.
- **The board refuses the write.** The reason and a near time to try again are remembered. Otherwise a document that is always refused would start a process with each round. One refused spec doesn't hold the others: it is left out of the write and named.
- **The started process never comes up.** Nobody holds a turn for it, so the next read of the PRs starts the next one.
- **A spec is claimed or has unsent changes.** Publishing skips it today. Claims and unsent changes are in the stamp, so a check starts when that ends.
- **A plugin update changes a rule.** Its number goes up, so the new version judges the board once. Only questions nobody asked before go to Git, a minute at a time at low priority.
- **Git fails, runs out of time or lacks a commit.** That is "unknown" in every question, and never "no". It is asked again at a time.
- **An older plugin runs beside this one.** It checks everything in its own way and under the same turn from 2.140.1 on. What it writes moves the board's tip.
- **A shallow clone.** "Not in the history" and the paths a commit adds can be wrong there. This clone goes by them, as today, and they aren't kept for others.

## How we know it worked

- The board says the same as if Git had been asked everything. A test compares both on random boards.
- With nothing changed, a round starts no process for the check. Today: one that starts 141 Git processes.
- One changed spec costs the same Git processes on a board of 10 specs as on one of 1,000.
- 8 readers and one change start one process.
- A backlog asks each question once, and a retry asks none.

Left out: a server of our own, a process that always runs, a rewrite into another architecture, keeping the whole Git history in memory, moving the other readers that only calculate in memory. The remote stays behind the ports it has today, so another one can take its place later.
