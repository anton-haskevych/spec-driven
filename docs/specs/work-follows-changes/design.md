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

**The sick layer is the store.** The hub keeps facts (documents, PRs, events). It doesn't keep what follows from them, so the check works it out again on a clock, and every board load does the same. In 24 hours only 310 of 2,880 half minutes had a change, and one write to the board touches 1.06 specs on average.

## The rule

> **Every answer to "did this ship?" has one owner. It is worked out when its facts change and remembered. Everybody else reads it.**

In React's words: the store exists, and the derived values are missing. The comparison ends at the remote: two computers reach the same answer on their own, and the board's record is where they meet.

Working something out of documents that are in memory is cheap and may happen anywhere. The rule is about answers that need Git or GitHub.

## How it runs

```text
 you · a teammate · GitHub
          │ a fact changes: a PR, a board document, main, a claim
          ▼
   the hub stores it                                      as today
          │
          ▼
   has anything moved, or did an answer run out?          ~0.6 ms
          │ no ──► stop. No process starts
          ▼ yes: take the turn in the same step
   ONE process compares each spec's stamp with the judged one  ~50 ms
          │ nothing due ──► stop. No Git was asked
          ▼
   for the specs that are due, ten at a time
          │ 1. judge once, and write down every answer Git and GitHub gave
          │ 2. write to the board. A retry judges again from those answers
          ▼
   remember per spec: the stamp, what couldn't be proven, when to look again
          │
          ▼
   board loads, waits and overseers read the answer
```

A **stamp** is a short fingerprint of everything the answer depends on. [What is in it](technical.md#what-is-in-a-stamp).

### The life of an answer

```text
            facts changed, or it ran out
        ┌───────────────────────────────────┐
        ▼                                   │
      due ──► judged ──► settled ───────────┤  nothing to do until a fact changes
                │                           │
                ├──────► look again at <time> ─┤  release running, commit not here yet
                │                           │
                ├──────► can't be proven ───┤  asked again when a fact changes
                │                           │
                └──────► couldn't check, <why> ┘  took too long or failed
```

These are words for people. The table stores no state, only the time and the reasons ([the table](technical.md#the-table)).
No row means due. A new or damaged hub therefore checks everything once.

## Decisions

> **Open:** what is remembered, conclusions or facts from Git. [The question](ledger/decision-what-the-check-remembers.md).

| Decision | What we chose | Rejected | Why |
|---|---|---|---|
| How a change is noticed | Compare a stamp per spec | A list of specs to check, filled when something changes (the seed's idea) | A list loses work when a process dies, a write is refused or an older version writes without it. Comparing finds it all the next time, as the full check does today. Measured: 6.5 ms for 157 specs, and 0.6 ms to see whether anything moved at all |
| | | Keep the full check, less often | It only hides the cost, and releases show later |
| Where answers live | A new hub table | A column in `release_checks` | 2.140 replaces those rows whole and would empty the column |
| What can't be proven | Remembered like any answer | Ask again each time | 24 or 25 merges came back on four boards in six days, always with "unchanged" |
| Who starts the check | The one that takes the turn in the hub, in the same step as finding work, as the sender does | Each reader that sees the news | 8 readers started 8 processes for one read |
| | | A process that always runs | The turn already gives one owner, and nothing has to be kept alive |
| Time | Each waiting answer says when to look again. Stuck ones are asked less and less, at most an hour apart | All of them with every read of the PRs | Releases that failed on 2026-12-26 were still asked about on 2026-12-31 |
| Two versions of the plugin | Each keeps answers of its own, by the number of its rules | The number inside the stamp | Installed versions share the hub. Each would find the other's stamps wrong and check the whole board again, in turns |
| What the check asked | Judge once and keep every answer. The write gets only those | A separate list of what to ask | The list would be a second copy of the rules of proof |
| Main's tip | Kept beside the answer when the answer depended on it | Part of the stamp, if the last answer was "not on main yet" | A stamp that depends on the last answer is no fingerprint of facts |
| A forgotten input | An answer is good for a day | For ever | A stamp can't notice what nobody put into it. About 156 cheap checks a day. A random test looks for such inputs before a release |
| Retries | Gather first. The plan inside the retry only compares | More tries, longer pauses | The board moved while a plan asked Git, so it started over |
| Board loads | Read the answer | Compare on their own | It is the same work, in the foreground |
| A job that runs too long | It looks at the clock between specs, and each Git call has a limit | A parent that kills it | The starter ends before the job does. What is finished is kept |

## What people and agents read

| When | Words |
|---|---|
| The check couldn't finish a spec | `Couldn't check whether <spec> shipped: <why>. Trying again at <time>. Nothing for you to do.` |
| GitHub or the board can't be reached | The line of today (`silenceLine`), and no second one |
| A PR merged and its spec wasn't checked yet, or the check couldn't read something | What an overseer reads today: `PR #7 of <spec> merged and a phase waits for it. A normal crew tick records it`. Never the advice to clear the wait |
| A merge can't be proven and nobody waits for it | Nothing new. The release line of its phase gives the reason, as today |
| A backlog isn't done after a minute | Nothing. That is normal work |
| Everything is fine | Nothing |

`<why>` is one of a fixed list: `GitHub didn't answer in time`, `Git took too long`, `Git couldn't read the history`, `the board refused the change`. The raw error stays in the hub. Words like stamp, due and judged never reach a person.

## Edge cases

- **A teammate or a cloud worker changes the board.** Its documents change, so the stamp differs.
- **Another spec starts to wait for this one.** Who waits is part of the stamp of the spec that is waited for.
- **The process dies.** Nothing was remembered, so the spec is still due. The turn is free once the process is gone.
- **The board refuses the write.** The reason and a near time to try again are remembered. Otherwise a document that is always refused would start a process with each round. One refused spec doesn't hold the others: a refused batch is written again spec by spec.
- **The started process never comes up.** The turn is signed with its process number, so it is free at once.
- **A spec is claimed or has unsent changes.** Publishing skips it today. That it is blocked is part of the stamp, so it is due when that ends.
- **A plugin update changes a rule.** Its number goes up, so the new version has no answers yet. It works everything off a minute at a time at low priority. Sessions of the old version keep theirs.
- **Git fails, runs out of time or lacks a commit.** That is "unknown" in every question, and never "no". The spec is asked about again at a time.
- **An older plugin runs beside this one.** It checks everything in its own way and under the same turn from 2.140.1 on. What it writes changes the stamps.
- **A shallow clone.** "Not in the history" counts as "unknown" there.

## How we know it worked

- The board says the same as a check of everything would. A test changes random facts on random boards and compares both.
- With nothing changed, a round starts no process for the check. Today: one that starts 141 Git processes.
- One changed spec costs the same Git processes on a board of 10 specs as on one of 1,000.
- 8 readers and one change start one process.
- A backlog costs each spec once, and a retry costs no Git.

Left out: a server of our own, a process that always runs, a rewrite into another architecture, keeping the whole Git history in memory, storing answers between commits, moving the other readers that only calculate in memory. The remote stays behind the ports it has today, so another one can take its place later.
