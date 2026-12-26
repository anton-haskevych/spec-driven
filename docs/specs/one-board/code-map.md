# Code Map — One Board

Load-bearing files this spec depends on or introduces. Only list files a new agent
needs to know exist to navigate the code — not every file that's touched.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/cards/ranking.ts` | Classify unranked cards and compare card schedules | 4 |
| `skills/spec/tools/portfolio/cards.ts` | Select cards and pending files for board and table | 4 |
| `skills/spec/tools/cards/delivery.ts` | Evaluate affected specs on the sending view | 2 |
| `skills/spec/tools/cards/confirmed.ts` | Match confirmed changes to immutable origins | 2 |
| `skills/spec/tools/sync/published-specs.ts` | Supply publication and deletion evidence to the sender | 2 |
| `skills/spec/tools/plan/file-obligations.ts` | Match checklists against board tasks and dependencies | 3 |
| `skills/spec/tools/plan/join-snapshot.ts` | Verify removals against the original plan and confirmed record | 3 |
| `skills/spec/tools/plan/new-spec.ts` | Plan creation for join, crew, plan apply and upkeep | 3 |
| `skills/spec/tools/plan/upkeep-soon.ts` | Start upkeep after a project change under a project lease | 3 |
| `skills/spec/tools/plan/upkeep-notice.ts` | Deliver confirmed moves and remaining work once | 3 |
| `skills/spec/tools/record/import-history.ts` | Read original backlog versions and legacy creation pairs locally | 5 |
| `skills/spec/tools/plan/upkeep-archives.ts` | Verify the source and reserve free archive names at the pinned tip | 5 |
| `skills/spec/tools/plan/upkeep-batch.ts` | Allocate cards across whole joins, coverage repairs and imports | 3, 1, 5 |
| `skills/spec/tools/plan/board-upkeep.ts` | Coordinate moves using the shared planners | 3, 1, 5 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/playbook/settings.ts` | Resolve defaults in both readers | |
| `skills/spec/tools/plan/board-base.ts` | Published switch before writing | |
| `skills/spec/tools/plan/join.ts` | Build the plan from all copies | |
| `skills/spec/tools/commands/join.ts` | Read the copies for manual join and crew enrollment | |
| `skills/spec/tools/commands/join-tidy.ts` | Check actual board tasks before cleanup | |
| `skills/spec/tools/plan/tidy.ts` | Progress and phase edits | |
| `skills/spec/tools/record/next-group.ts` | Replay against current remote state | |
| `skills/spec/tools/cards/spec-card.ts` | Coverage and seed | |
| `skills/spec/tools/cards/intents.ts` | Local card replay and edits requiring handover | |
| `skills/spec/tools/cards/backlog-card.ts` | Source identity and remaining files | |
| `skills/spec/tools/core/land-on-main.ts` | Land archive and removal together | |
| `skills/spec/tools/commands/list.ts` | Board, table, filter and JSON paths | |
| `skills/spec/tools/page/plan-rows.ts` | Group cards after classification | |
| `skills/spec/tools/context/request.ts` | Capture routing | |
| `skills/spec/tools/runtime/package/contents.ts` | Installed alias and guide mapping | |

## External references

- See the related specs in CLAUDE.md and the implementation survey in research/.
