# Work Kinds — Design

## Problem
The plugin knows "code" and "no code". Setup, checks, messages and design all sit in "no code", most views don't show
even that, and a spec counts as finished only when every box is ticked. So a finished build looks unfinished, code waits
for things it doesn't need, and people sort the board by hand. Facts: `research/`.

**For whom:** Anton and Taras reading the board, and every agent that plans, picks or closes work.

## The five kinds

| Kind | Means | Who does it | Can code wait for it? |
|---|---|---|---|
| `design` | Something to make and agree on before building: a mockup, picture, draft | Agent drafts, person agrees | Yes |
| `code` | Something to build in the repo | Agent | Yes |
| `setup` | A switch, data, an account, a manual release; no code | Agent or person | Only with a reason |
| `check` | One look, done in one go, whose answer decides what is built next | Agent or person | Only with a reason |
| `ask` | Someone has to answer or be told | Person | Only with a reason |

**Not a phase of any kind:** watching something for days, "N clean nights", "after 20 PRs", confirming our own work after
the merge. The babysitter looks at a release once. What must be known over time is built as a test or an alert, and only
when that is the spec's goal. On 2026-12-25 CRM had five such phases: none was ever finished, four sat open, one was dropped.

## Live

One finished state. Code shows **live**; work that never ships shows **done**. The plugin sets it automatically for workflow releases. Manual releases need confirmation.

```
all boxes ticked ─► PR merged ─► every workflow run on that commit succeeded ─► live
                                 (or a later run of the same workflow that contains it)
confirmed empty run list at least 10 minutes after merge ─► live
the PR touches something released by hand (settings) ─► "merged · awaiting manual release" until someone marks it
an unresolved failure ─► "merged, release failed"
```

A manual path or deployment gate takes precedence over workflow results and the timer. Incomplete evidence stays pending. Deployed but switched off is live. Turning it on is an open `setup` phase.

On the board a code phase stays open for release until it is live, even after the last merge. It needs no more coding while it waits. File plans keep their existing completion rules.

**A spec closes itself** when no design, code or setup phase is open. An open `ask`, or a `check` nothing waits for, doesn't
hold it: the closing line names it. Keep these items in the board’s no-code lane on later visits. A named phase can still be completed without reopening the build. A card is only offered for closing, never closed by itself: in December the board
offered two cards whose spec was finished but whose request wasn't met (c168, c283).

## What people see

Board:
```
READY   ★ = shares no files with anything in flight
  1 ★  gift-cards · 4 (PR B)   code     /spec execute   p1
  2    staff-roles · 1         design · interactive   /spec execute   p2

SETUP, CHECKS AND QUESTIONS
  set up  studio-media · 12    Jane's studio gets its first video
  ask     tags · 9             Export of contacts from Jane     blocks tags #10 · needs the header row
```

Status, resume and list (one line under the table, replacing `M of N done`):
```
studio-media · built and live · left: set up 2, ask 1
gift-cards · left: code 3, design 1, set up 1
```
Label design as ready for an interactive session. Crews build code only. Show merged work awaiting release separately from code to build. Say “activation pending” only for a known outstanding switch.
The table and focus rows use the same line without repeating the name. Use `awaiting merge 1` for built work and `awaiting release 1` for merged work, separated by ` · `. Zero counts are left out. Phases from before this spec that only say "no code" count as `no code 4`.

Status table: the Status column says `✅ live`, `✅ done`, `🟣 merged` (with the reason it isn't live), `🔵 built · awaiting merge`, else as today. A tick in a file plan stays done unless a release mark proves live. The
Phase column ends with the kind when it isn't code: `9 — Contacts export · ask`.

Page: a square is green only when live. `merged` gets its own shade. Bars split "to do" into code and no code.

Execute with no phase named: takes design and code before anything else. If only no-code work is ready it says so and lists it.

## Refusals (final text)

| When | Text |
|---|---|
| New phase without a kind | `phase <id>: say what kind of work it is: design, code, setup, check or ask` |
| Code waits on setup, check or ask without a reason | `phase <id> waits for <id> (<kind>): say what the code takes from it in why, or drop the wait` |
| A check nothing waits for, in a new plan | `phase <id> is a check whose answer changes nothing here: drop it, or let the phase it decides wait for it` |
| New release wait on a named non-code target | `phase <id> waits for a release of <ref> (<kind>): use needs for this work or name the code that ships` |
| Kind changed on work that shipped | `phase <id> has merged code; its kind stays code` |

## Decisions

| Decision | What we chose | Rejected alternative | Why |
|----------|---------------|----------------------|-----|
| Kinds | Five, with design | Four | Design is what code really waited for in 6 of 17 cases · Anton |
| Finished states | One: live (done for work that never ships) | merged, deployed and done side by side | "All say the same thing" · Anton |
| Recording inferred release | Repeat the guarded PR observation at the current tip | Queue an unconditional mark | A failed write can wait for the next refresh. A stale mark could close new work |
| Who marks live | The plugin, from GitHub's runs on the merged commit | A person or the babysitter (today) | 80 of 363 recent CRM phases were marked; 17 waits hung on a missing mark |
| Setup for live | None by default; a project names only what it releases by hand | A list of deploy workflows per project | Works at once in every project |
| Storage of a phase's kind | New field `work`, with `code` still written beside it | Replacing `code` | Older versions still need `code`. Protect changes in evidence requirements per spec |
| Name | `work` | `kind` | `kind` already means five other things in the tools |
| Storage of a card's kind | Reserved tags | A card field | An unknown card field makes the card vanish in older versions and may duplicate it |
| Same, second option | Reserved tags | A document beside the card | One more thing to keep in step; tags already sync, queue and show |
| Wrong or mixed kinds | Rules when writing + refusal when saving + three questions in review | Review alone, or a sixth reviewer | Phases added later never see a review; a tool can't judge meaning · Anton agreed |
| Unneeded checks | Refused in a new plan | Allowed but not blocking | They pile up and nobody returns to them · Anton |
| Closing specs | By itself | A proposal | Nothing in it is left to decide |
| Closing cards | Proposal, as today | By itself | A finished spec doesn't prove the request was met |
| Old phases | Keep "no code" until touched or reviewed | Sorting all at once | Standing rule: no bulk backfills |

## Edge cases
- **Kind this version doesn't know** (from a newer one): read as "no code" or code by the `code` field; never an unreadable phase.
- **GitHub can't be reached, or no `gh`:** nothing is marked; the phase says `merged`.
- **Reverted work:** live means it was released once. A revert is new work, as today.
- **A phase spread over several PRs:** live when all of them are.
- **Specs in files, not on the board:** they show and check kinds. Marking live by itself needs the board, because only it knows the merged commit.
