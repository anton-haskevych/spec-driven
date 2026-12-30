---
date: 2026-12-29
wave: 1
lens: implementation
slug: synthesis
brief: product-brief.md
---

# Recon Wave 1 — Synthesis

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

The four reports of this wave are saved whole next to this file: [what commands read](2026-12-29-wave-1-what-commands-read.md), [how plan changes are saved](2026-12-29-wave-1-how-plan-changes-are-saved.md), [outside calls and enforcement](2026-12-29-wave-1-outside-calls-and-enforcement.md), [freshness and cloud workers](2026-12-29-wave-1-freshness-and-cloud-workers.md). Paths are relative to `skills/spec/tools/`.

## Verified by the author after the reports
- A named look checks every worktree and writes nothing back: `board/folder-look.ts`. Crew looks pass `names: []` and take the same path: `commands/crew/observe-board.ts`.
- `refresh` can publish release state while the caller waits, and starts the senders: `sync/keep-current.ts`.
- A cloud start refuses on an unsent board change of its spec: `crew/publication.ts`, `crew/verify-start.ts`. It merges main into the lane only with a shared branch or a merging producer: `sources` in `commands/crew/cloud-steps.ts`. That a worker really got old documents was not observed.
- One failed round hides every cloud branch until the next good one: `observedBranches` in `sync/cloud-tips.ts`.
- A revision refuses assigned work in `plan/revision/preview.ts`. No planner in `plan/ops` checks claims. An unknown saved kind is held while later changes go on: `record/next-group.ts`.
- **Lint, tried in a scratch project with Bun 1.5.0:** a local plugin under `[lint] plugins` works. A 10-line rule caught `git.run(["push"])`, the same call on a variable named `g`, and `ls-remote` in `board/`. Today's rules caught only the first.
- **Plain paths, measured:** one status in each of 70 worktrees, 7 at a time, without the wildcard: 1.5 s in total.

## Corrections to what was said before
- The full check in a named look is a choice, not an oversight. Commit `c4f009255` (#191) made it because remembered facts can hide a finished tick, start a second worker on a phase, or show an unreadable folder as clean.
- Dropping the temporary claims is unsafe. They are the only thing that stops a claim landing between the check and the push. A longer delay makes that window longer.
- "The agent is told" is only true where a change carries what it was based on. `setWork` does not, so a later edit silently wins.
- There is no single place all outside calls pass: 171 files start a process or reach outside, and about a dozen bypass `Runner`.
- A growth problem next to worktrees: many commands parse every spec to answer about one.

## Proposed, not approved
- **Showing and acting differ.** Show, list, status and preview use remembered facts and print their age. Whatever starts or claims work checks folders again, with plain paths.
- **The temporary claims stay and move to the sender.** On this Mac, work with an unsent plan change cannot be claimed until it is sent.
- **Files go first, the board after them.** The files' push carries one ref, so Git LFS asks once. The board and claims go without hooks. A new preview must then accept its own delivered files, which today reads as "Competing guidance".
- **A change carries what it was based on.** A real clash is refused and the session gets both values.
- **Nothing waits for a refresh except work that must be certain.** Hooks and session start wake the refresh and the senders. No service that is always running.
- **The guard lands early** with today's violations on a list that only gets shorter.

## Neighbors
All are `related`. None owns this change.
- `overseer-recovery` (#191, #193): its safety rules for named looks and revision receipts must stay true.
- `cloud-workers`, `cloud-worker-choice`: own the cloud start. This spec changes only what is sent before it and how pushes are noticed.
- `workflow-context`: edits `dispatch.ts`. Coordinate.

## Still open
- Clean timings of `plan apply` and `trees prune`.
- Whether `status` gets under a second once it loads one spec.
- How an edit made through a shell or an editor is noticed. Hooks see only the agents' edit tools.
- What a session on an older plugin does with a saved plan revision. Raising the writer version stops all older sessions on the Mac.
