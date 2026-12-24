# Phase 7 — A crew keeps cloud workers busy by itself

**Goal:** a crew started with a number of cloud workers fills them from the ready work.

**Outcome:** you say "use up to three in the cloud for this spec" once, and your overseer keeps them busy until the work or your weekly limit runs out.

**Files to touch:**
- skills/spec/tools/commands/crew/start-crew.ts, direct-crew.ts, tick-selection.ts
- skills/spec/tools/crew/weekly-limit.ts (new)
- skills/spec/oversee-crew.md

## Implementation guidance

`crew start --cloud-workers <n>`, zero when absent, changeable while it runs and kept on a takeover. The number comes on top of the
local workers. Phases that need a deploy, a tunnel or a person's computer stay local.

The limit is read as in `technical.md` → *Weekly limit*: shown always, and from 90% nothing new starts in the cloud by itself.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
