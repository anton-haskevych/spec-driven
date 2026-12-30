# Phase 2: persona council on the plan (2026-12-30)

Scope: job selection and delivery of instructions. Council: Linus Torvalds (whole design, layers), flight software engineer (failure modes, tests), developer experience (the receiving agent). Input: the plan beside this file. All three keep whole files and one pure rule.

## Adopted

| What changes | Why |
|---|---|
| On Claude the procedure is always inline. A pack that doesn't fit beside it stays at a saved path, for a direct caller too | The median CRM pack plus the procedure is over 30,000 characters, so the fallback would have been the normal case (Linus, DX) |
| The producer asks the entry how to show the pack | Nothing is cut out of finished text, and the dispatcher's warnings stay around it (Linus) |
| `launch.mergeBack` is saved with the launch | The launch knew it and dropped it. An open task on a merge-back or review launch is a conflict now, decided by code (Linus, flight) |
| A finished phase with neither is a hand-off only | A worker that ticked its own last task and loads the skill again (flight) |
| A session that a crew sent for this work never counts as a direct owner | Without a phase in the request, or after its launch was closed, it has no assignment and would get the PR decision (flight) |
| A saved answer counts only for the exact question, given before this launch, and not when the question was just closed | An answer can also come while the worker that parked is still open (flight) |
| Corrections begin with a look whether the reviewed commit is still the PR's head | The marker stays after the fix was pushed (flight) |
| Forks of preflight and council go into one question after the council | A parked worker's turn ends, so the council never ran (DX) |
| The Codex reviewer rules leave `worker.md` for the code procedure | Limited jobs would read them (Linus) |

## Not adopted

- **Allow every unclaimed worker on a parked phase** (Linus). The launch check proves an answer only for the question of that moment. The hub is open anyway.
- **One file for merge-back and corrections** (Linus). Each job would read the other's steps.
- **One chunk per session instead of three** (DX). The project's stopping rule, no part of this phase.
