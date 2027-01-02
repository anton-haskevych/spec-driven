# Phase 5: persona council on the plan (2027-01-01)

Scope: a board load stops asking Git, an overseer's line depends on what a settle has seen, and commands share the hub's answers. Council: Robert C. Martin (whole use case, layers, clean architecture), a SpaceX flight-software engineer (shared state, races, versions, maintainability), Kent Beck (tests, smells, and the overseer who reads the line).
Inputs: the recon and preflight notes beside this file. Opinions only. Nobody ran tests.

## Verdicts
| Question | Martin | SpaceX | Beck |
|---|---|---|---|
| Kept answers without a Git, decided before the printer | yes | yes | yes |
| "Judged" is the project's stamp plus "settle failed" | too wide, and it flaps | keep, with fixes | replace: remember what was asked |
| Waiter only in files | never the advice | never the advice | never the advice |
| Commands share the answers | own commit | new book after a fetch, guard the main | own commit |

## Adopted
| What changes in the plan and where | Why |
|---|---|
| The settle's row remembers which questions this clone could not answer (`judged_projects.unanswered`). Empty list: everything was answered. Nothing there: Git failed or the settle ended before it asked. It replaces `unsure` | All three: a failed release would have changed another merge's line, and a missing commit would flip with every claim |
| On a board an open question counts as "may still be proven" unless the row is current, the question is in that list, or added paths were answered for an older main | Beck, Martin: each flip wakes an overseer |
| "On main" is never in the list, and a "no" about an older main is open | A merge may have just arrived with main |
| The rule is in `plan/`, and `board/seen-merges.ts` only puts it together | Martin |
| After a fetch `gitMergeEvidence` starts a new book with main's new tip | SpaceX: a pinned "no" would stay |
| An answer that reads main is saved only when that is the hub's main, in the same statement | SpaceX: a clone that is behind would overwrite the settle's answer |
| The first test also expects the merged PR and the owed phases, and compares all Git calls | All three: "unknown" to everything starts no Git either |
| 6.4 is a commit of its own, and a command finds its project once | Martin, Beck |

Found while checking: `inHead(head, { head })` is used in three places to bring a PR's head into this clone (`next-pr.ts:36`, `continue.ts:159`, `place-system.ts:65`). With shared answers another clone's "yes" would skip the fetch. They get a function that says what it does.

## Not adopted, and why
- **Never the advice for a waiter in files** (all). A settle doesn't know that waiter and never records a finished producer for it. "A tick records it" would be said forever, and it is false. The phase asks for the advice there. It says to look at main first, and clearing the wait is then the only way on.
- **Count "not on main" as open when GitHub says merged** (SpaceX). A merge into another branch would read "a tick records it" forever. The window is one round, and it is there today.
- **Ask first and pass kept evidence in `continue` and `pr-sync-send`** (Martin). `technical.md` leaves foreground commands as they are, and with shared answers a retry asks nothing anyway.
- **Keep the last line in the news while nobody judged** (Martin). The list of questions makes the line stable where it flipped.

## Accepted
- A settle in a clone that lacks a commit decides the line for a clone that has it, until the next settle.
- A producer that only files wait for can switch lines when the board changes.
