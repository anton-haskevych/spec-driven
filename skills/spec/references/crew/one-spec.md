# 7. One spec

`/spec oversee-crew <spec>` points this session at one spec: it plans the order, runs the spec's lanes (PR groups) side by side, gathers their work on the spec branch `feat/<spec>` and ships it as one final PR. Pointing it at the spec is the whole instruction. Several run at once, one per spec. Every [common rule](../../oversee-crew.md) holds, with these differences:

- **`--spec <spec>` goes on every crew command** except `crew launch` and `crew check`, which find the crew themselves. `crew tick <spec>` is short for `crew tick --spec <spec>`.
- **It works from the published plan.** `crew start --spec` puts a plan that is still in files on the board when the project has it on. Conflicting copies are kept and named.

## Dead ends

On resume or takeover, run the first normal tick before you change groups or clear a dependency. A recorded release goes first. If the tick names a merged PR and asks for `crew continue`, follow [continuation](one-spec-release.md#continue-a-named-run-after-its-integration-pr-merged) before anything else, also when the last box just closed or a cloud worker still has the lane. Then, on `Dead end`, on a dependency cycle and after every takeover or resume, look for one as [Dead ends](dead-ends.md) says. A sound plan needs no change and no question.

## Ship mode never waits

For final, requested and ship-alone PRs read **Standing ship mode** from live `context status <spec>`. It resolves `ship:` (the upgraded board owns even a cleared field), then `pr.ship`. Only if unset use `hold-for-review` and babysit the final PR to green and hold it. Never ask it in *Needs you*, and never merge to main on a default. Only the person running the crew makes a spec merge itself, by saying so: `crew direct --spec <spec> ship <spec> auto`.

An approved current head gets a fresh launch without `hold`. Never lift a delivered hold. After a push check approval again.

## Ticks

`crew tick --spec <spec>` works this spec alone, one worker per lane. A phase that needs another lane's work waits until that work is on `feat/<spec>`. Its lines, beside §3's table:

| Line | Do |
|---|---|
| `PR group ready: <spec> <group> → the PR moment` | Only a ship-alone group prints it: §4, with this section's ship mode |
| `Dead end · …` | *Dead ends* above. Only the phases on that path wait |
| `Read before it starts: …` | Read those tasks as [Dead ends](dead-ends.md#a-changed-plan) says. Only they wait |
| `Release check: …` | No worker runs it and you never record it. Ask the named person once ([release checks](one-spec-release.md#release-checks)) |
| `… waits for the merge of … · PR #<n> merged, but it is not proven to hold <tasks>` | Check that work on the default branch, then follow the line |
| `PR moment: <spec> final PR` | `crew launch babysit <spec> default` (`hold` for hold-for-review). The babysitter opens the PR from its tree on `feat/<spec>`, merges main into it from then on, and in hold-for-review writes *How to review* one section per phase. Report its final line as §4 step 6. While a phase is open and nobody asked for a release, this launch starts nothing and names what is in the way |
| `<spec> held · <what>` | Report the missing delivery evidence or obligation and what clears it |
| `Finished: <spec> delivered, run ended` | Report the PR outcome (`#<n> merged` or `held for your review`), include any `Left:` list and stop. For a review after that, `/spec oversee-crew <spec>` starts a crew again, and §4 *After review* applies |

- **A plan change by another session** ends your wait, and a `spec-driven news:` line says who changed what. Read `ready <spec> --order` again before the next launch. A cloud worker gets no news: send it the change with `crew message`.
