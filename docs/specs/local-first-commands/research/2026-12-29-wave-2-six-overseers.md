---
date: 2026-12-29
wave: 2
lens: implementation
slug: six-overseers
brief: product-brief.md
---

# Recon Wave 2 — Six overseers at once

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Read for [D10]. Paths are relative to `skills/spec/tools/`.

## Verified
- **Every crew looks for itself.** One coordinator per machine watches all crews (`crew/coordinate-crews.ts`), but each tick is a process of its own (`tickInBackground` in `commands/crew/background-ticks.ts`). Looks are joined only inside one process (`pending` in `commands/crew/observe-board.ts`). Crews tick side by side.
- **A look is a named look**, so it checks every worktree (wave 1).
- **How often:** a crew ticks when something it watches changed, then rests 2 s, 4 s and so on up to 60 s while things keep changing. A quiet crew is checked every 20 s without a tick.
- **What one look costs:** `plan show` used 106 CPU seconds (22.7 user, 83.6 system) and a preview 98, in 35 s, with 70 worktrees. Nearly all of it is that search.
- **Already shared:** one refresh from the remote per project (lease `sync <project>`), one sender per project, one coordinator, six local worker slots for the whole machine. Cloud workers take no slot.
- **Remote pushes** are grouped, at most one every 10 s, because GitHub asks for at most six a minute (`sync/sender.ts`).
- **Overlap** between specs is compared from declared files before a start (`crew/workspace-overlap.ts`, `graph/overlap.ts`). The guide tells overseers to work independently and to write to another one only for a concrete conflict, dependency, incident or handover.

## Measured over 24 hours, this Mac, 2026-12-28 to 29
From 5 s samples of processes at 10% of a core or more. Short processes are missed. Not all Git comes from this plugin.
- `git status`: about 9,600 CPU seconds. Coordinator and its ticks: about 4,800. Other Git: about 8,000. All sampled processes: about 108,000.

## Inferred, not measured
- Six crews that look at the same time cost about 600 CPU seconds, one minute of all ten cores. A live run with six crews was not made.

## Proposed, not approved
- One look per project and change, kept in the hub with its time. A crew that needs newer facts asks for them once, for all crews waiting.
- One limit for background Git on the whole machine, whatever the number of crews.
- Overseers hear about specs that wait on each other or share files through the hub. Direct messages stay for decisions.
- The six-overseer case is an acceptance test that counts looks and Git processes with one crew and with six.

## Neighbors
- Card c40, "One overseer runs a chosen set of specs": the agreed answer for closely related specs. Not part of this spec.
- The load of the workers' own builds and tests is not reduced by this spec. The six slots and the cloud limit it.
