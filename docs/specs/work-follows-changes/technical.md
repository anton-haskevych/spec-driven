# Technical

Paths are relative to `skills/spec/tools/`. Names of new things are proposals until preflight. Numbers are from 2026-12-31, one Mac, CRM board, unless they say otherwise.

## What exists

- A round stores PRs (`pr/seen-pulls.ts`, `storePulls`), board documents (`record/confirmed.ts`, `storeStep`) and main (`sync/tips.ts`).
- `refresh` starts a settle when `prs_at` moved (`sync/keep-current.ts:155`). `prs_at` moves with every answer of GitHub, changed or not.
- A settle has two halves: `recordSeenPrs` (`plan/record-seen-prs.ts`) and `settlePublished` with `settleLive` (`sync/live-policy.ts`, `sync/settle-live.ts`).
- What counts as merged is in `plan/delivery-history.ts` and `plan/merge-proof.ts`. What counts as released is in `plan/live-rules.ts` and `plan/ops/live.ts`. **Neither changes here.**

## The table

One new table, `settled_specs`. `SCHEMA` goes up. `WRITER` stays, because older versions don't need it.

| Column | Holds |
|---|---|
| `project`, `spec` | Key |
| `stamp` | What was judged |
| `outcome` | `settled`, `waiting`, `unproven` or `stopped` |
| `reason` | For people |
| `owed` | PRs whose merge isn't on the board yet, with their phases, as JSON. Board loads show them today |
| `settled_at` | When it was judged |
| `again_at` | When it has to be judged again though nothing changed. Empty: when the day is over |
| `tries` | How often in a row it waited or stopped |

- It starts empty after damage (`comesBackFrom` is not the damaged file). Empty means due.
- A row is written only after the spec's writes landed or proved unnecessary.
- **The stamp saved is the one that was judged**, taken before judging, never one taken afterwards. Its own write then makes the spec due once more. That second look writes nothing. A stamp taken afterwards could hide what somebody else changed meanwhile.
- `synced` gets one column, `settled_stamp`: the stamp of the whole project at the last time nothing was left. It answers "has anything moved" without reading documents.

## What is in a stamp

Everything comes from the hub, in memory, without Git.

| Part | From | Why |
|---|---|---|
| Path and version of each document of the spec | `documents` | Tasks, PR documents, merges, gates, layout |
| Number, state, head, base, fork and merge commit of each PR it owns | `pulls`, matched as `ownsPr` does | A merge. CI, review and labels stay out, because they change all the time and decide nothing here |
| Which of its phases another spec waits for | `mergeWaits` over all specs | A new waiter makes an old merge matter |
| Which of its checks another phase requires | `requiredChecks` | Decides whether it can be done |
| Whether a claim or an unsent change blocks it | `claims_now`, `unsent` | Publishing skips it meanwhile |
| Main's release policy and the allowed statuses | `main_documents`, the taxonomy file | Gates and manual paths |
| Main's tip, only if the last answer was "not on main yet" | `synced.main_tip` | 93 moves of main a day must not make everything due |
| The number of the rules, `SETTLE_RULES` | A constant beside the rules | A release that changes what counts as proof raises it |

Waiters, checks and owners need all specs at once. That is the 41 ms for everything, in the process that saw a change, and not at all when `settled_stamp` still fits.

Wave 1 lists what the full check repairs today. Each line there has to be a part above, a time in `again_at`, or a missing row. Phase 3 goes through that list with a test for each.

## When an answer runs out

| Case | Look again |
|---|---|
| Release running | With each read of the PRs in the first hour after the merge, then after twice the time of the last pause, at most an hour |
| Merge without workflow runs | Ten minutes after the merge, as the rule says |
| Release failed | After 5 minutes, then twice the last pause, at most an hour. A later run can repair it and nothing here notices |
| Waits for a gate or a manual release | Not by time. The board changes when somebody passes it |
| A commit isn't in this clone | After 5 minutes, then twice the last pause, at most an hour |
| Stopped or failed | After 5 minutes, then twice the last pause, at most an hour |
| Everything else | After a day |

The pauses are the agent's choice. Only the ten minutes exist today. The clock is the real one. Today `prs_at` serves as the clock, and `observeReleases` refuses a second pass for the same one (`sync/release-observe.ts:57`). That goes.

Nothing runs while no session, page or crew is there. That is the case today too.

## Who starts it

`takeSendingWhenLeft` (`record/sending-turn.ts:45`) is the model: one transaction finds that work is left and takes the turn. The process takes it over with `handOn`.

- The lease keeps its name `settle <project>` and its 30 minutes. 2.140.1 and later then stay out while it is held. One name has one length (`gotcha-one-lease-name-has-one-length`).
- 2.140.0 and older know no lease. They go on until those sessions restart.
- Who may not write (`writes: false`) starts nothing, as today.

## Gather, judge, write

1. **Gather** for the due specs: ancestry, paths, missing PR heads, release runs, main's tip.
2. **Judge** with the functions of today. `MergeEvidence` is already a parameter. It gets answers that were gathered.
3. **Write** with `snapshot: true`. At a new tip the plan compares versions and asks for nothing.

**An answer nobody gathered is "unknown".** A task that appeared meanwhile can raise one. Then nothing is proven, nothing is remembered as final, and the spec is due again.

"Unknown" never becomes "not merged" (`plan/delivery-history.ts:8`). In a shallow clone "no" counts as "unknown", because the hub is shared by all clones of a project and only one of them may be cut.

Order inside a spec stays: prove a merge before a newer PR replaces its document (`ship-completed-phases`, `principle-ask-the-phase-not-the-group`).

## Limits

- A check works for at most **60 seconds**, looks at the clock between specs and leaves the rest due.
- A local Git call inside it gets **20 seconds** (`timeoutMs`, `core/run.ts:17`). Calls to the remote keep their limits.
- It runs at low priority, and its Git with it.

These are limits of this one job. On 2026-12-29 Anton cut "a machine limit for background Git". This is not that, and must not grow into it. Both numbers are the agent's choice.

`synced.release_problem` exists, is written and is shown nowhere. It becomes the place for "stopped". The condition `prs_at = ?` on its write goes, because it drops the reason exactly when a job took long.

## Other writes that ask inside the retry

| Write | Asks inside today | Can be gathered before | Must stay at the tip |
|---|---|---|---|
| `plan/board-upkeep.ts:47` | Main, all worktrees, origin's branches, claims | All of it | The choice against the view, `authorized()`, and that main is still the one that was read |
| `plan/published-coverage.ts:26` | Main and its documents | Both | The card's number and what is covered |
| `sync/publish-live.ts:29` | `ls-remote` | Main's tip | Claims, unsent changes, versions |

Foreground commands that ask inside the retry stay as they are. A person waits for one of them at a time. [Full list](research/2026-12-31-wave-1-where-the-work-repeats.md).

`boardUpkeep` is the only one that needs an async plan. Once it gathers first, `PreparedPlan` (`record/write.ts:35`) can go and the compiler refuses the next one.

## Tests

- Count Git processes, never time (`_playbook/gates.md`). Cost tests live in `tests/simulator/`, which every `verify` runs. The folder has 3 seconds.
- A count of 0 proves nothing when the check never ran. Each of these tests first sees it do work.
- A new fixture, `tests/many-merges.ts`, beside `tests/many-folders.ts`. [What exists and what gives wrong answers](research/2026-12-31-craft-names-tests-and-what-goes.md).

## What would change the plan

- A stamp that differs for many specs all the time. Then a part of it is too wide. Measured on 120 board writes: 1.06 specs on average, 31 at most.
- More than about 20 Git processes for one due spec. Then reading the history once (1 to 4 s, 80,000 commits) is worth it.
