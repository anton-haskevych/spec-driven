# Pipeline Review — Design

## Problem
What was promised lives in calls, chats and mail; what is planned lives on the board; what works lives in production.
In December 2026 it took three long sessions to compare them once, and ranking all of it together was never done.
Numbers and lessons: `research/`. **For whom:** the owner of a product with customers; Anton and CRM Dance first.

## The flow

```
"review the pipeline since November"
  1 Scope     period, sources, rules          one message: what will be read, what can't be
  2 Read      every source to the end         one reader per small slice, saves as it goes
  3 Group     same thing said twice = one     every statement lands in a piece of work or is dropped with a reason
  4 Check     one agent per piece             works · partly · missing, and what is left by kind
  5 Refute    a second agent per piece        only what would change the board
  6 Match     card, spec, closed card, new    never a second card for the same thing
  7 Settle    finished work, passed dates     over the whole board, not only what was said
  8 Rank      every open card against the others
  9 Page      and one short list for the owner
```

Unfinished and "later" pieces from the last run go in again at step 4, also when nobody mentioned them since.
A run can stop anywhere. "Continue the pipeline review" in a new session picks it up.

## What it may do by itself

| By itself | Waits for the owner, in one list at the end |
|---|---|
| Close a card whose work is live and confirmed twice | Any change to a P0, in or out |
| Add, merge, tag and give a kind | A date that was promised to a customer |
| Rank P1 to P3 | Dropping something that was promised |
| Drop what nobody needs any more, with the reason | |
| Set a passed date that nobody promised to none | |

**At most 5 P0s.** A sixth comes as a swap: "Kiosk in, competition calendars down to P1?"
Ranks: P1 a paying customer is stopped or was given a date · P2 promised without a date, or there is a way around · P3 nice to have, or only prospects asked.
Current customers count; prospects and former ones only support a rank.

## The page (private)

```
Pipeline · Nov 1 to Dec 24 · 4,092 things said → 147 pieces
Fix now 6 · Build next 22 · Later 66 · Dropped 20 · Already live 13        filter: customer, kind

Fix now
  Only the owner changes a balance     code     Academy Ballroom    promised Nov 14, missing
  ...
Yours to decide (3)
  1  P0: failed-autopay alert in, competition calendars down to P1
  2  "Student type for staff", promised for Dec 15: new date or drop
Set up or ask, not on the board (46) ▸
Not read: WhatsApp, 36 minutes of the Oct 31 call
```
Every row opens to: the words, who and when, what is true today and how that was checked.

Closing message: the counts, what changed on the board, what couldn't be read, and the numbered list. A reply like "1 yes, 2 drop" settles it.

## Decisions

| Decision | What we chose | Rejected alternative | Why |
|----------|---------------|----------------------|-----|
| Form | A mode of `/spec`: `pipeline` | A separate skill | It lives on the board's commands and rules |
| Name | `pipeline` | `review` | `/spec review` reviews a spec |
| Agents | One per piece, small slices for readers | One per product area (December's first try) | 9 of 13 big checkers ran out of room; none of 145 small ones did |
| Checking | Twice before the board changes | Once | The first check was wrong in some detail on 88 of 147 |
| Where evidence lives | Outside the repository, on this computer | The board, or `docs/` | It holds private messages; some repositories are public |
| What is shared | Cards, and nothing else | Sharing the run | Another person starts their own run; the board shows the result |
| Rules and sources | One file in the project's playbook folder | Settings keys, or a spec's playbook | A review belongs to no spec, and older versions reject unknown settings |
| Changing cards | One reviewed file, applied at once | One command per card | December's updates were the slowest part |
| P0 limit | 5, swaps only | No limit | Ten "urgent" things have no order · Anton |
| Starting | Only when asked | On a schedule | "Some kind of workflow that I would trigger myself" · Anton |

## Edge cases
- **A source can't be opened:** tried again later in the run, then named on the page. "No message found" is never written as "nobody was told".
- **Nothing new since the last run:** steps 2 and 3 are skipped; the board half still runs.
- **A card changed while the review ran:** that change is left out, shown again with the card as it is now.
- **First run in a project:** no cutoff, so the period must be named; the rules file is written from the owner's answers.
- **A repository anyone can read:** new cards get a neutral sentence instead of a customer's words, and no customer names.
