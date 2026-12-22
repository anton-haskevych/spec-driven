---
date: 2026-12-21
wave: 1
lens: implementation
slug: stuck-records
brief: product-brief.md
---

# Recon Wave 1 — Records that outlive their evidence

*Source of record — do not edit. Distilled into the spec by `/spec create`.* Paths start at `skills/spec/tools/`. Plugin 2.97.23, source `1ba15364`. Private evidence stays under support cases rowan and aspen (`support:<key>-20261221`).

## Verified

- **The mistake.** "Is anyone still working?" is answered with "can we prove the work was delivered?". The hold is stored. The proof needed to clear it is temporary and is deleted by other actors.
- **One dead row gets three answers.** `crew/ordinary-capacity.ts` frees its slot, `commands/crew/targeted-launch.ts:101-107` counts it as busy, `crew/ordinary-picks.ts:31-41` marks it unsafe so `commands/crew/tick.ts:153` never closes it. The same capacity file still refuses a new launch of that target because the title is listed.
- **How rows were orphaned.** On 2.70.3 and 2.70.4 close-out refused finished workers for a missing `[handoff]` commit or `Crew:` line. Their overseer ran `claude rm`. Every later tick repeated "is gone; close-out missing its tree". The oldest orphan dates from October 19. They began blocking other crews once `launchCheck` (2.96.0) read every run's rows.
- **Scale.** 40 rows in one project, 38 with no job and no reservation. A rule that counts a row only while something live backs it gives 34 delivered, 2 unfinished, 4 out. File-overlap refusals drop from 50 to 15 of 220 ready execute rows. Six rows were checked one by one. The rest rely on the rule.
- **Prototype.** Filtering rows by roster and reservation inside `launchCheck` turned the real refused launch into an accepted one, read-only. 25 crew test files gave the same result with and without it, 188 pass and the same 1 fail. It covers the launch check only and treats absence as death, which wave 2 shows is unsafe for Codex.
- **A dead lock does the same.** `trees prune --auto --spec` stalled in an index read and was stopped with SIGTERM. It left `workspace.legacy-<pid>-<nonce>` scoped `spec:[repo, spec, cwd]`. `crewLeaseProblem` refused every same-spec crew write. Five close-outs printed "close-out changed". Main moving during the recheck was suspected and disproved.
- **Ended Codex claims** read `unknown`, cannot be taken over, and count as live in close-out (`claims/rules.ts:40`, `crew/close-out-run.ts:51`). Confirmed by calling both functions.
- **Manual recovery worked.** With the owner's approval the six rows and the one lock were removed by hand. The first crew then launched exactly one worker, which took its claim. The second crew's close-out is still to be confirmed.

## Earlier incidents with the same shape

| Case | Evidence that vanished | Repair added |
|---|---|---|
| c8 Inbox, 2.97.22 | Worktree pruned before close-out | `crew/pruned-execution.ts` |
| c10 babysitter, 2.97.23 | Launcher exited before the send | `crew/launch-recovery.ts` |
| Bun crew, 2.97.19 | Launcher died before the worker id was saved | `crew/launch-receipt.ts` |
| Partial phase 4a.5, 2.97.4–5 | Worker stopped before publishing | `crew/pickup-evidence.ts` |
| Bun PR babysitter, open | Thread unloaded, reply lost | none |
| Dead rows and dead lock, open | Job removed, process killed | none |

Crew code grew from 1,667 lines on December 12 to 9,436 on December 21.

## Design input

Five independent designers got the facts and none of our options. All five separated "running" from "delivered" and put one shared function behind every reader. Cut after review and approved by the user: rescue refs for unsaved edits, replacing `reservations.json`, fencing every push, a migration or repair command. The reservation stays because it is the only guard between a send and the claim.

## Reuse

Claim take and its remote ref already refuse a phase held by a live session or another machine (30 of 30 claim tests pass). Reservation compare-and-swap, the prune guard and `sharedLaneProblem` stay.

## Still open

Proof of death per host, the lock family, whether a late worker is tied to its launch, and what depends on close-out proving delivery. Wave 2 covers these.
