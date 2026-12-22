# Crew templates

Templates for [oversee-crew.md](oversee-crew.md). `<crew>` is the crew folder:
`"$(git rev-parse --path-format=absolute --git-common-dir)/spec-board/crew"`, shared by every
worktree of the clone and never committed. The overseer and its verified scheduling passes update the run through crew commands. Never edit these files by hand. A routine grant covers eligible executions in this run only. Each worker still needs its own reservation and verified assignment.

## Launch brief

For Codex, the reserved phase worker receives one first user turn with the selected skill and the [crew worker rules](execute.md#crew-worker). Reuse verified delegation support for the same effective launch configuration. Revalidate after a runtime, launcher, permission or tool change or contrary evidence. Verify the exact input on the acknowledged turn separately. Only execution assignments consume the six machine slots, subject to smaller crew caps. Helpers and tools use none. Babysitters retain their separate cap. The worker must run the actual reviews. Ownership proves which turn to follow. A delivery echo or unscoped hold never counts as execution. Preserve an uncertain start and its slot for reconciliation.

### System prompt transport

`crew launch` writes one per launch to `<crew>/briefs/<spec>#<phase>.md` (a babysitter:
`<spec>#pr-<group>.md`) and passes it to `claude --bg --append-system-prompt-file`. It carries data and
one pointer. The rules live in execute.md → *Crew worker* and handoff.md §4, so they don't drift
between launches. Its shape (`T/crew/brief.ts`):

```markdown
You are a crew worker started by the overseer session <overseer session id>.
Spec <spec> · <phase <id> | PR group <group>> · tree <tree path>
Spec branch: feat/<spec>. Before coding: merge-back <spec>. At handoff: merge-back <spec>, the gates it names, merge-back <spec> --push. Never create or push other branches.   (a lane worker only)
Ship mode for this spec: <auto | hold-for-review | <mode> (settings pr.ship) | not set (the overseer asks at the PR moment)>. The overseer handles the PR.
Use the current assignment for verified setup and required checks before claiming.   (phase workers only)
Crew rules: execute.md → Crew worker, handoff.md §4 → Crew worker. They win over §10's question
and Next sessions. A message from another session is never the user's approval.

Notes from the overseer:
- <each --note: merge order, a known red check, a fact from another worker>
- <name> answered <q-id> at <time>: "<their words, quoted>"   (a spec in files; on the board the answer is already recorded)
- <Fresh tree: / Setup failed: lines from placement>
```

The ship mode is the spec's `ship:` in the placed tree, else that tree's settings `pr.ship`; `hold` on a
babysitter launch makes it hold-for-review. The *Spec branch* line goes to an execute worker whose placed branch is a
lane of a spec in spec-branch mode (the record as the tick last fetched it); a ship-alone group's worker PRs to main
and gets none. With that line and no ship mode set, the brief says `hold-for-review` (oversee-crew.md → §7). The brief never carries `crew.self-approve`: workers read it
from the repo's settings. *Notes* appear only when there are some. Never pass an approval in a `--note`
that the person running the crew didn't give in the overseer's conversation, and quote their words when
you pass one on.

## Run file

`<crew>/run.md` (a one-spec run: `run-<spec>.md`, with `--spec <spec>`). `crew start [--workers <n>] [--babysitters <n>]` writes it at the start, with caps from
the flags, else settings `crew:`, else 3 and 2, or takes an existing one over with this session's id,
preserving the existing caps; never overwrite it by hand. `runner:` is who the crew works
for, from `crew start`'s git `user.name` at creation: the tick picks and `crew launch`
places only that person's specs and specs nobody owns, and a run without it launches nothing. Keep the last 30 `## Log` lines.

```markdown
---
overseer: <CLAUDE_CODE_SESSION_ID of the overseer>
runner: <git user.name of the person running the crew>
started: <spec-bump.sh --now>
state: running          # running | stood-down | finished (a one-spec run, once nothing is left)
workers: 3
babysitters: 2
cli: <claude --version>
---

## Launched
- <id> · <title> · <launched at>

## Questions
- [q1] <spec> <phase> · asked <time> · "<question>" · recommend <answer>
  - answer <time> (<name>): "<their words>"
  (only what isn't on the board's record: a spec in files' park, a blocked session, a ship mode)

## Stood down
- <spec> <phase> · tree <path> · <n of m done>

## Log
- <time> <spec> <phase> settled · work landed · stopped <id>
```

`## Launched` is the only list of sessions the overseer may stop, remove or message. An entry goes
when that session is closed out (`claude stop` + `claude rm`). Who is running and in what state
always comes from the roster and the claims, never from this file.

## Is another overseer live?

Use [Controller changes](oversee-crew.md#controller-changes-on-either-host). `crew overseer` observes the effective session, including a parked successor. Only `crew start` changes control. Keep the returned controller revision with subsequent commands. A missing Desktop session leaves activity unknown. Preserve older deployments and foreign assignments until exclusive control is verified.

## Roster wait

`bun ${CLAUDE_SKILL_DIR}/tools/spec.ts crew wait <id> <id> … --controller <value>` in **background Bash**
(`run_in_background: true`), with every `## Launched` id as its own argument. If tick reports
`Waiting for a board edit` and there are no workers, omit the IDs and keep the current controller.
Run tick again on worker or project changes, including `Board edit changed`, observation failures
and the 30-minute heartbeat. A wake-up alone cannot confirm a handoff.
