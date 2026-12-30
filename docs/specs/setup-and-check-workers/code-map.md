# Code Map — Setup and Check Workers

Load-bearing files this spec depends on or introduces.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/pr/phase-place.ts` | `placeOf`: branch, folder, base and phases of one place | 1 |
| `skills/spec/tools/trees/own-tree-facts.ts` | Whether a finished setup or check folder still has something that is nowhere else | 1 |
| `skills/spec/tools/ready/who-runs.ts` | Who runs a kind, here and in the cloud, and the reason when nobody does | 2 |
| `skills/spec/tools/crew/own-place-landed.ts` | Whether a finished setup or check phase arrived | 2 |
| `skills/spec/tools/crew/finished-line.ts` | What the overseer hears at its end, with the files that stay | 2 |
| `skills/spec/tools/crew/needed-code.ts` | Needed code that the folder lacks, for the brief | 2 |
| `skills/spec/tools/commands/crew/no-progress.ts` | What the overseer reads about a phase that isn't started again | 3 |
| `skills/spec/tools/tests/simulator/outside-changes.ts` | Outside changes, notes and checks of restarted setup in the simulator | 3 |
| `skills/spec/tools/commands/crew/lead-back.ts` | Leads an overseer from `launch execute` back to its crew | 4 |
| `scripts/agent-test.ts`, `scripts/agent-test/` | Fresh agents answer the new messages and go on after a killed worker. Run by hand | 4 |
| `skills/spec/tools/crew/rules/cloud-evidence.ts` | What a cloud worker saw as one line of evidence, and whether its phase still has the kind | 6 |
| `skills/spec/cloud-worker-code.md`, `skills/spec/cloud-worker-without-code.md` | What a cloud worker is told for its kind of work | 7 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/core/work-kind.ts` | The kinds, and which one a phase has | |
| `skills/spec/tools/pr/groups.ts` | The layout. Holds the places | `decision-places-in-the-layout.md` |
| `skills/spec/tools/crew/read-landed-work.ts` | Whether finished work arrived | `gotcha-done-is-not-landed.md` |
| `skills/spec/tools/close/gather.ts` | How a local worker ends | `gotcha-two-ends.md` |
| `skills/spec/tools/pr/lane.ts` | Neighbor of the lookup for branch, folder, base and key | |
| `skills/spec/tools/trees/place.ts` | Gives a phase its folder | |
| `skills/spec/tools/trees/naming.ts` | Reads a spec from a branch name | |
| `skills/spec/tools/crew/pick.ts` | What a crew takes, and what may run side by side | |
| `skills/spec/tools/commands/crew/start-check.ts` | The refusal | |
| `skills/spec/tools/crew/deliver-lane.ts` | What leaves a branch | |
| `skills/spec/tools/crew/attempts.ts` | When a crew stops trying | `decision-a-question-is-no-failed-try.md` |
| `skills/spec/tools/commands/launch.ts` | Opens tabs | |
| `skills/spec/tools/crew/rules/cloud-report.ts` | Reads a cloud worker's notes | `gotcha-wrapped-notes.md` |
| `skills/spec/tools/crew/cloud-brief.ts` | What a cloud worker is told | |
| `skills/spec/cloud-worker.md` | The cloud worker's rules | |

## External references

-
