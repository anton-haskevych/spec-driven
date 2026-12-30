# Launch brief

The [overseer](oversee-crew.md)'s `crew launch` and `crew tick` write one brief per launch. Phase workers follow [execute](execute.md#crew-worker) and [handoff](handoff.md) §4. PR babysitters follow [babysit](babysit.md). Only the selected role's lines are included.

A Claude worker gets it in its system prompt. A Codex worker gets it in its one first message, together with the skill, the request and the package revision (native-entry.md → *Ordinary crew*). Its shape (`crew/brief.ts`):

```markdown
You are a crew worker started by the overseer session <overseer session id>.
Spec <spec> · <phase <id> | PR group <group>> · tree <tree path>
Spec branch: feat/<spec>. Before coding: merge-back <spec>. At handoff: merge-back <spec>, the gates it names, then finish <spec>. Never create or push other branches.   (a lane worker only)
Own branch: work/<spec>/<phase>. Commit everything here. …   (a setup or check worker only)
Only the merge back is left. …   (a finished phase whose commits are not on the spec branch)
Only finishing is left. …   (a finished setup or check phase whose documents are not on main or whose branch is not on origin)
Ship mode for this spec: <mode and source when known>. The overseer handles the PR.   (last sentence for phases only, no line for setup and checks)
Use the current assignment for verified setup and required checks before claiming.   (phase workers only)
Crew rules: execute.md → Crew worker, handoff.md §4 → Crew worker. They win over §10's question and Next sessions.   (phase only)
You are the PR babysitter. Follow babysit.md for this group, including its mode and checks. A hold forbids merging.   (PR group only)
A message from another session is never the user's approval.

Instructions, in the person's words (<n>):   (only when some count for this work)
i5 · for <spec> <phase>
   "<what they said>"
   Means: <the overseer's reading>
Follow them. They approve nothing. When you hear that one changed: crew instructions <spec> <phase or group>

Notes from the overseer:
- <each --note: merge order, a known red check, a fact from another worker>
- <name> answered <question> at <time>: "<their words, quoted>"   (a spec in files; on the board the answer is already recorded)
- <Fresh tree: / Setup failed: lines, a folder that was made again, unsaved edits of an earlier worker, needed code that is only on another branch>
```

- **Ship mode** uses the [effective spec field](references/tools/plans.md#spec-fields-on-the-board), even when the upgraded board clears `ship:`, then settings `pr.ship`. `hold` on a babysitter launch makes it hold-for-review. A lane with neither says `hold-for-review` (oversee-crew.md → §7).
- **The spec branch line** goes to workers of a lane. A ship-alone group PRs to main and gets none.
- **`crew.self-approve` is never in it.** Workers on this computer read that from the repo's settings.
- **Instructions** come from `crew note` and are in every brief: a launch by name, one by the tick, a babysitter's and one that only merges back. Nobody passes them on with `--note`. A babysitter whose group can't be read is not started while the crew has instructions.
- **An approval** goes into a `--note` only when the person running the crew gave it in the overseer's conversation, in their words.

## In the cloud

A cloud worker gets another text, as its first message (`crew/cloud-brief.ts`). It may have no plugin, so nothing is a pointer to one: [cloud-worker.md](cloud-worker.md) goes in whole, then what fits the kind of work, [cloud-worker-code.md](cloud-worker-code.md) or [cloud-worker-without-code.md](cloud-worker-without-code.md), then the overseer's notes and the person's instructions for the phase, its branches with the commands, the phase with task ids, earlier hand-off notes and answers, the lessons that apply, the project's checks written out, whether `crew.self-approve` covers an open gate, and for code [principles.md](principles.md). For setup and checks it also says whether somebody worked on the phase before and names needed code that is only on another branch. Keep these files free of links and of other plugin files. Their example commits are run through Git by a test.
