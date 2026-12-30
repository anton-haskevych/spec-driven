# Plan changes

For an approved reorganization use [revision](#revise-existing-work-together). For individual changes use `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase …` ([Spec-file writers](tools/plans.md#spec-file-writers)). Each command finds where the spec lives, its files or the board's record once it has joined ([Join](tools/plans.md#join)), and writes there. Mode files never ask which: they run the command.

| Change | Command |
|---|---|
| Tick a task | `phase tick <spec> <phase> "<prefix>"\|#N\|<task-id> [--evidence …]` |
| A phase is deployed | `phase deployed <spec> <phase> [--date YYYY-MM-DD]` |
| A new phase | `phase add <spec> "<title>" --work <kind> [--after <id>] [--needs …] [--why "ref=reason"]… [--pr X] [--task "<text>"]…` |
| A phase with two jobs | `phase split <spec> <id> "<title>"… [--items "b:1,2"]` |
| Tasks to another phase | `phase move <spec> <task>… --to <phase> [--from <phase>]` |
| Kind, edges, PR group, gate, title, Outcome | `phase set <spec> <phase> [--work <kind>] [--why "ref=reason"]… [--needs …] [--needs-merged …] [--needs-deployed …] [--same-files-as …] [--pr X] [--gate …] [--title …] [--outcome …]` |
| Add, reword or drop a task | `phase task <spec> <phase> --add "<text>"… \| --edit <task> "<text>" \| --drop <task>` |
| Park, answer | `phase park` / `phase unpark` (or `question answer <spec> <q-id>`) |
| Hand-off note | `phase note <spec> <phase> --file <note.md> \| --clear` |

- Choose one [kind](phases.md#work-kinds) per phase. Decide [which phase waits](phases.md#which-phase-waits). Supply the whole changed edge list and repeat `--why` per input, e.g. `phase set <spec> 4 --needs 1,2 --why "1=CSV headers" --why "2=Owner’s choice of rounding rule"`. A release-only prerequisite goes on setup. A split inherits kind, reasons and gate. A correction must preserve shipped work, completed evidence and approvals.
- **Join before individual changes.** Execute, review, update and handoff run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts join <spec>` before their first individual phase change. For a linked revision skip this step. Keep join for actual enrollment, migration and banner repair. The board defaults to on with `origin`. The published [playbook](tools/checks.md#playbook) controls whether a spec can join. Pass on the `join:` line. `already on the board` and `The board is off here` mean there is nothing to do. An unresolved refusal stops the operation. Never treat a frozen file as a fallback.
- **Read it the same way.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts context status <spec>` (the phase table) and `context execute <spec> <phase>` (one phase with its tasks, ids and evidence) read either home. A joined spec's files hold no boxes, so never read its progress from them.
- **Name a task as the pack shows it**: by its id (`2.3`) on the board, by its text or `#N` in files (`#N` counts open tasks only: `#1` is the first one not yet ticked).
- **Report what the command printed.** Its line is the report line (plan version, ids, what moved); don't re-derive it from files, which a joined spec no longer updates.
- **Prose stays in files.** Goal, guidance, notes, files to touch, `design.md`, `technical.md`: edit them as always. The spec's status goes through `spec.ts spec-status <spec> <status>` (both homes; on the board a hand edit of `status:` changes nothing).
- **Without Bun** (no `bun`, a cloud session) make the same change by hand in the files: the box in the phase file, the `progress.md` line, the frontmatter edge. A joined spec isn't changed by hand: its `progress.md` says it is on the board. Read it there and leave the change to a session with Bun.
- **Reading a joined spec without Bun:** `git fetch origin refs/spec-board/record`, then `git show FETCH_HEAD:specs/<spec>/spec.json` (the phases in order) and `git show FETCH_HEAD:specs/<spec>/phases/<id>.json` (one phase: edges, tasks with their ids and evidence).

## Take the reasons along

After every plan change, single or together, but not for a tick, bring the prose of the phases it touches up to date and save it with the change.

- When work moves, splits, merges or changes direction, its reasons, limits and inputs go along. Take out what no longer holds, such as a wait that is gone. Tell the phases that use the result what they get now.
- A changed decision stands in the phase with its reason and what it replaced, also when no task changes.
- Then ask [handoff's question](../handoff.md#2-reflect-and-redirect): what do you know right now that a fresh agent won't? Many planning sessions end without a handoff.

A small change may need one sentence, or none.

## Revise existing work together

Use this flow for an agreed reorganization or verified in-scope review corrections. The revision verifies each plan’s current home. Do not run join again for an existing board plan. During discussion only read or preview. Preserve every approval requirement. Leave individual phase commands for a single independent change. Never recreate an existing plan with `plan apply`. [Take the reasons along](#take-the-reasons-along).

Claude Code and Codex use the same plan and crew recommendations. `plan show`, `ready <spec> --order` and a revision preview leave queued saves in place. They create no checkout and start no worker. A conditional recommendation names evidence the tool could not verify. Keep open decisions and review requirements in the plan until the board shows them resolved.

1. Read `plan show <spec> --json`. Select `--phase <id>` for live task wording in each phase under review. Look at incoming waits, claims, conflicting ticks and open questions. Use `planVersion` from this view.
2. Put the agreed changes in one JSON file outside the package. Use `plan revise <spec> --file <changes.json>`. For each other plan the user authorized, append `--also <name>`. Keep single-spec reviews within their own spec.
3. Save the exact JSON output to a separate preview file. Check its summary, resolved tasks, source and destination, required guidance and approvals. Explain the impact in plain words. Stop for a material unresolved choice. Reconcile a pending change if it conflicts with the reviewed work. Independent progress can continue.
4. When authorized, use `plan revise <spec> --file <preview.json> [--also <name> …] --apply`. Use the normal protected entry on each host. A revision of plans on the board is saved on this computer at once and reaches GitHub in the background. Keep that file until it says `already on the board`. The same command again never applies it twice. Keep all review reports. With `ifText` a task that changed since the review is refused when you apply, and needs a fresh view and a new decision. A lost response or pending checkout uses the same preview and scope again. Never recreate the transfer to recover. Read the affected plans again and report outstanding approvals.
5. A phase can change while somebody works on it. The answer names who does. Sessions with a plan on the board hear of it as news and decide themselves what it means for their work. Do what the line says for a worker that no news reaches. Work that goes on after the preview is no obstacle: a task finished meanwhile stays where it is, and new phases keep their numbers and files. When the board has no place for a revision any more, all of it stays here and news names the step. Then preview again. A revision that also changes a plan in files is still compared with its preview, so there preview again after any change.

```json
{
  "planVersion": 21,
  "changes": [
    { "moveRemainingTasks": { "fromPhase": "2b", "toPhase": "4a" } },
    { "retirePhase": { "phase": "2b", "replacedBy": "4a", "reason": "Calendar now owns publication" } }
  ],
  "preferredOrder": [{ "phases": ["1a"] }, { "phases": ["2a", "4a"] }]
}
```

An earlier group wins among eligible phases. A group can tie several items. Omit the order to keep it, or pass an empty list to clear it. Do not invent dependencies for priority.

Each change has one operation. Use `fromSpec` for another authorized plan, `toSpec` for transfers and `spec#phase` for a successor in another plan. The source and destination of `moveTasks` take the same fields as `moveRemainingTasks` plus a list of `tasks` by exact ID. Other operations are `addPhase` (title, tasks, required `edges.work`, optional `after` and other edge fields), `setPhase` (phase and fields), `splitPhase` (id, titles and matching items lists of open positions starting at 1) and `changeTask` (phase, action and texts for add, or task, ifText and replacement text for edit, or task and ifText for drop). Include the reviewed wording for corrections.

For example, add work with `{"addPhase":{"title":"Sample","edges":{"work":"setup"},"tasks":["Get CSV"]}}`. Correct a phase with `{"setPhase":{"phase":"2","fields":{"work":"code","needs":["1"],"why":{"1":"CSV headers"}}}}`. When redirects combine incompatible reasons, supply a fresh `why` for the destination.

File plans retain identity and retirement history in `revision.json`. Keep it with the plan. A revision with file changes prepares a scoped commit on the current published branch and sends the documents and board together. Use the project's publication checkout. A refusal leaves the original scope in place. Never copy a pending plan into frozen files.

### Move a pending design approval

Here code phase 11 has no other prerequisites. Phase 11a is an independent design phase. Move the pending gate by ID and make 11 depend on 11a in the same revision. Include any existing prerequisites in the full `needs` list.

```json
{
  "planVersion": 1,
  "changes": [
    { "moveTasks": { "fromPhase": "11", "toPhase": "11a", "tasks": ["11.3"] } },
    { "setPhase": { "phase": "11", "fields": { "needs": ["11a"] } } }
  ]
}
```

Verify that implementation stays in 11 and the approval and its unanswered question now belong to 11a, task 11.3. No reverse edge or cycle. Keep answered approvals where they are, even when unticked. Leave an ambiguous phase-wide question in place and report the blocker.

### Retire a phase

Inspect incoming references and outstanding work first. For a true successor, move all remaining tasks intact and use `retirePhase` with `replacedBy` and a reason in the same revision. Check each redirected wait and its reason.

For obsolete waiting with no successor, preserve real prerequisites on each consumer and remove only redundant edges. Account for implicit order, shared files, other specs, open questions and approvals before dropping anything. If a dependency or approval cannot be preserved, leave the phase intact. Drop only obsolete open ordinary tasks with `changeTask` and `ifText` alongside the consumer edits. Retirement checks tasks open at the start of a revision, so reread the confirmed plan and use a fresh revision for `retirePhase` with a reason once no open work or incoming references remain. Keep completed evidence and retirement history.
