# Phase 3 · One command moves the crew to a fresh chat

**Goal:** `crew rotate` starts the next overseer, which takes over once, whatever breaks in between.

**Outcome:** you say "move to a fresh chat" and it happens, with workers running and a pause kept. If the new chat doesn't start, the old one carries on. Medium risk.

**Files to touch** (under `skills/spec/tools/`)

- `crew/rules/rotation.ts`, `crew/rules/takeover.ts`, `crew/actions/rotate.ts`, `crew/overseer/rotation-store.ts`, `commands/crew/rotate.ts` (new)
- `hub/schema.ts`, `crew/crew-actions.ts`, `commands/crew/crew-commands.ts`, `commands/crew/show-crew.ts`
- `runtime/overseer-chat.ts` (`permissions`), `launch/title.ts`, `launch/request.ts`, `crew/actions/launch.ts` for the shared start
- `tests/simulator/`
- `skills/spec/oversee-crew.md`

## Implementation guidance

Follow [technical.md §5](../technical.md#5-the-rotation). Write the rule and its table test, then the simulator steps, then the command. The first real host is Claude, through `WorkerHost.start`. The adapter must not learn that this session is an overseer: everything special is a plain value on the start request.

Try the Claude row *Must be tried for real* in [§7](../technical.md#7-the-two-apps) first. Overseers already run in the background today, when a tab was sent there, so taking over and waiting should work. The long idle time is the open part. If something fails, stop and say so.

The takeover is a rule of its own already, in `crew/rules/takeover.ts`. Since this phase `takeOverCrew` in `crew/rules/rotation.ts` wraps it, and that is what `commands/crew/start-crew.ts` calls. Nothing else may change `runs.overseer` to somebody.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The lost pause, reproduced on 2.99.0: a pause sent while another session takes over is dropped, the crew runs on, and the new overseer can neither pause nor hand off until someone resumes. The cause is that the pause is tied to the overseer (`crew/run-authority.ts:15`). The hub's takeover should have ended this. Its replay is a named simulator case either way.
