---
date: 2026-12-22
wave: 1b
lens: implementation
slug: daily-workflows
brief: product-brief.md
---

# Recon Wave 1b — the daily workflows this has to serve

*Source of record — do not edit. Distilled into the spec by `/spec create`.* Drawn from two weeks of sessions, Git history and the board, December 8–22, then corrected by Anton. Times are approximate. The full report stays private, because this repo is public.

## Workflows in scope, in Anton's order of correction

1. **Handing work from one person to the other.** Taras works his day, his commits go to the remote feature branch as he makes them, and Anton continues where he stopped. They do not work on one spec at the same time. Needed: branch, progress, notes and open questions arrive together, and uncommitted work is not lost when someone just stops. December 16: a local edit blocked the pull and Anton had to ask for a full briefing.
2. **Running a crew.** Needed: the overseer knows at once when a worker finishes or dies. Finished workers sat unnoticed for 24 minutes on December 21 and 3.9 hours on December 17.
3. **Leaving crews to run.** Needed: an open question stops only the work that depends on it. December 20: nothing started for about 9 hours after one question.
4. **Many specs at once.** Five or more sessions were active in about a third of the active time. Needed: unrelated specs never block each other. December 18: one spec saving its plan made another spec's launch fail and left its place taken.
5. **One spec depends on another.** Needed: the waiting spec's sessions are told when its part lands or changes. Today agents find out by reading and messaging.
6. **"What is happening?"** Asked about 39 times. Needed: one quick, true answer.
7. **An idea or a call becomes a spec.** Needed: the local main folder is current. December 21: publishing was refused because it was 451 commits behind, held by one file identical to main's.
8. **Everything closes at once.** Needed: what was running is known and can resume.
9. **Closing a session.** Asked about 17 times, and it is a workflow, not a question. The spec is handed off, its status is updated, documents, journals and specs agree, the source of truth is clear, and local leftovers are cleaned up. Then one sentence: safe to close, or the one thing still open.

## Assumed, stated to Anton, not objected to

- A person is told at once when someone changes a decision in their spec.
- No session deletes a folder another crew might still use.

## Out of scope, by Anton

- Replacing a tired overseer: `overseer-continuity` owns it.
- When a crew may merge its own PR: another spec owns it.
- Warning about branches that fall behind main: not needed.

## Command waits

About 3,200 foreground tool calls took 14.5 hours in total, added up across parallel sessions. In CRM `crew tick` typically took 19 s, `phase tick` 15 s, `crew launch` 14 s and `board ready` 14 s. The longest waits were not commands. They were finished workers nobody noticed and crews parked on one question.
