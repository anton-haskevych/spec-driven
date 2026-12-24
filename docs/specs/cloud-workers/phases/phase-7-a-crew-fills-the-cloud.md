# Phase 7 — A crew keeps cloud workers busy by itself

**Goal:** a crew started with a number of cloud workers fills them from the ready work.

**Outcome:** you say "use up to ten in the cloud for this spec" once, and your overseer keeps them busy until the work or your weekly limit runs out.

**Files to touch:**
- skills/spec/tools/commands/crew/start-crew.ts, direct-crew.ts, tick-selection.ts
- skills/spec/oversee-crew.md

## Implementation guidance

The first phase that the released plugin sends to the cloud (6a). PR C waits for 7a, so nothing here ships before the trial is over.

`crew start --cloud-workers <n>`, zero when absent, changeable while it runs and kept on a takeover. The number comes on top of the
local workers. Phases whose file says `cloud: false` stay local, with that reason.

The number is what the person said, and nothing caps it. The weekly limit is read as in `technical.md` → *Weekly limit*: from 90%
nothing new starts in the cloud by itself. "No more cloud today" sets the number to zero, and running workers finish.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
