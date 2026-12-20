---
date: 2026-12-20
wave: 2
lens: implementation
slug: phase-evidence
brief: product-brief.md
---

# Why a released claim cannot prove a clean boundary

*Immutable research snapshot. Source revision a58fd4d7, plugin 2.97.20. Paths start at skills/spec/tools unless marked otherwise.*

## Verified

Two follow-up explorers traced handoff evidence and repeat delivery.

- `plan/record-tick.ts:18–60` normally saves code to its own branch before recording a task. Offline work can be queued. `plan/state-source.ts:37–71` separates a complete writable plan from a display that can omit unreadable phases.
- `plan/phase-stage.ts:10–25` can report todo for a partially checked phase with a bare commit. `board/joined-activity.ts:21–40` can omit activity when a local tree is absent. `commands/crew/tick-ports.ts:53–69` identifies a subset eligible for continuation.
- `skills/spec/handoff.md:164–184` publishes even a handoff in the middle of a phase. `publish/merge-back.ts:43–78` lands the whole lane and can advance the branch again after publishing documents. `crew/verified-handoff.ts:50–56,69–125` accepts a recent note or question and verifies publication even for partial work. `crew/retirement.ts:60–78` removes the temporary publication record after successful retirement.
- `crew/lane-close-out.ts:82–95,121–145` checks containment, including lane commits beyond the last checked task. `tests/crew-close-out-run.test.ts:134–149` exercises a park before the first tick.

## Reproduction

In a disposable local repository with five phases, the third worker committed one unfinished file and handed off with zero completed tasks. The actual merge-back command put that file beside the first two on integration. The phase still read todo. The low-level opener sent the whole branch to the simulated GitHub endpoint. Running the handoff after opening instead moved the reviewed head. No real GitHub actions were used.

In a separate record replay, lanes A, B, A, C, A shared three deliveries. Resetting an unfinished lane after the first merge changed phase 1 from merged to built. The second merge gave phase 1 the later PR number. The archived PR survived without its phase membership. See `plan/ops/continue-branch.ts:10–43`, `plan/docs/pr-doc.ts:14–24` and `plan/phase-stage.ts:17–20`.

## Reuse

Compare the full published plan, local and remote ownership, verified lane work and the actual candidate against its base. A phase filter cannot remove a commit from Git. The useful evidence exists at worker close-out, before it is discarded. Preserve the existing recovery of legitimate partial handoffs. Keep historical delivery separate from a lane's next PR.

## Still open

How does the crew wait through review with no workers? Which operations can change the reviewed head, and what happens after an external or squash merge?
