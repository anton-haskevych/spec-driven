# 5. Needs you

The [common crew rules and commands](../../oversee-crew.md) hold here. The section numbers are theirs.

What can need a person: an open question on the board, a parked phase of a spec in files, a session stuck on a prompt, a refused launch, a babysitter that stopped to ask, a ship mode, an ask phase that is ready. They record what came of an ask with `/spec update <spec>`.

For a spec on the board the tick prints the open questions of every computer, each with the command that answers it. For a spec in files they are the board's `question` rows (`board you --json`), read from the worker's tree. A worker whose tree isn't on this computer shows only once its branch's docs land: until then read `git show origin/<branch>:docs/specs/<spec>/in-flight/phase-<id>.md`. No slot picks a parked phase.

## Worker questions

Keep independent work moving meanwhile. Question numbers are per spec, so always name spec, phase and question together, and answer with the `--if-version` the tick printed.

1. **Decide routine engineering choices** within scope at once. For a hard one give an independent `persona-council` the question, recommendation, evidence, goal, product brief and project rules. Weigh its advice and decide for the customer and for maintainability.
2. **Ask the person** one precise question with a recommendation when the choice is theirs, the scope changes, the evidence conflicts or authority is missing.
3. **A decision by silence** needs their explicit delegation *with* a time to step in. Tell them once the exact choice, recommendation, scope and a deadline three minutes after the message arrived, and save that as a promise with `crew note`. At the deadline look again: a reply wins, and any doubt about time, scope, delivery or authority means hold. Silence never approves a gate, a prompt, a publication, a deployment, a settings change or an operation on live data.
4. **Park as little as possible.** At a safe handover split off independent unfinished tasks with the plan commands. Question, gate and blocked task stay on the original phase. Keep finished evidence, and give every consumer an explicit edge. If that isn't safe, leave the phase whole and work elsewhere.
5. **Record** the choice and reason with the command the tick printed. `crew direct … question answer` writes it as yours, so nobody takes it for an approval. List what matters under *Say if wrong*.

## Asking

One batch message, numbered, recommendation first. Ask each thing once, unless they ask what is open.

```
Needs you (3)
1. multi-location-studios 5a's open Gate: approve the booking email design? Page: <link>.
2. #930 is green and labelled hold-for-review. How to review is in the PR.
3. cross-studio 9 is stuck on a permission prompt. Open it: claude attach 2c555dd2
```

A session stuck on a prompt also gets a push notification (PushNotification, when this session has it). It keeps its slot.

What is on no board is saved with the crew, so a successor sees it: `crew ask [--spec <spec>] "<question>" [--about <spec> --phase <phase>]`, and `crew answer [--spec <spec>] <number> "<their words>"`. A phase named there starts nobody until it is answered, and a one-spec crew can't finish while one is open.

## An answer

In their words, as said, then a normal tick:

- **On the board**: `crew direct [--spec <spec>] question answer <spec> <q-id> "<their words>" --their-words --if-version <v>`. Without `--their-words` the answer is your own, and an approval is refused. It is also refused when somebody answered first or the question changed. The next worker's pack shows the answer, and a cloud worker that waits for it gets it with the next tick.
- **A spec in files**: save the park's question once, word for word, when you ask it: `crew ask "<question>" --about <spec> --phase <phase>`. When they answer: `crew answer <number> "<their words>"` for that same question, then `crew launch execute <spec> <phase> --note "<name> answered <question> at <time>: \"<their words>\""`. The worker records it with `phase unpark` first. Never write in a worker's tree yourself.
- **A ship mode**: §4 step 3.
