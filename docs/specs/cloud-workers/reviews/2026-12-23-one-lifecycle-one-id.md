---
date: 2026-12-23
spec-phase-at-review: 1 — Where a worker runs is separate from who it is (nothing built)
agents: [council: Linus Torvalds, SpaceX flight software, clean architecture and DX, founder as user; principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: one-lifecycle-one-id
---

# Review — one-lifecycle-one-id

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

The three ideas that carry the spec are right: where a worker runs is separate from who it is, Git is the channel, and the cloud is off
unless asked for. What was missing is everything between "commits are read" and "the crew acts on it". As first written, the first tick
after a cloud launch would have freed the phase while it was being built, and a second worker would have started. That is the one thing
the spec exists to prevent, and the crew simulator could not have seen it.

The findings cluster in one place: a cloud worker meets crew code that was written for sessions on this computer. The council's fix was
a state of its own for cloud workers. The five reviewers then showed that a second lifecycle, message slot and start recovery beside
the existing ones brings new versions of the same bug. So the final shape reuses what is there: `Worker.state`, `Worker.message`, the
`WorkerHost` interface and `runAction`. New are only the commit reader, the terminal start, the brief, and carrying work home.

All five verdicts: fix-then-proceed.

## Forks put to the user

1. **Should a phase that is being built on the Mac be able to move to the cloud?** For: it is the moment the Mac struggles. Against: only
   new phases is smaller. Answer (Anton, 2026-12-23): yes, add it.
2. **Phase 6 waited for Anton to name three phases and to confirm the end. Keep both stops?** Answer: drop both. The first three phases
   he sends are the trial.

## Resolved by the synthesizer

- **One lifecycle.** `Worker.state` decides, the cloud run only adds facts. (Principal engineer: guard a second table. Code quality and
  prior art: reuse the state. Taken: reuse, it removes the impossible pairs.)
- **A complete host in two halves.** Council: the adapter only starts and writes. Prior art: a full `WorkerHost`. Both hold: the adapter
  in `runtime/claude/` starts and writes, an observer in `crew/` answers the rest from the report, and one function joins them.
- **One id**, `cloud-<8 characters>`, for the row, the claim, the branch and what people see.
- **A launch action of its own** beside `launch.ts`, sharing its steps. The local one stays untouched, which makes "off" easy to prove.
- **No launch id in the notes.** The branch names the launch.
- **The overseer closes a silent cloud worker itself.** Nobody reads a closed branch, so the reason to ask a person is gone.
- **Older plugins are stopped by the first cloud launch**, not by the release.
- **The project names its cloud setup file.** No CRM path in the plugin.
- **Phase 1 ships alone (PR A), 2 to 5 as PR B. Phase 4 is split:** starting (4) and bringing work home (4a).
- **Phase 8 stays.** Four of nine wanted it in a spec of its own. It has its own PR, blocks nothing and nothing waits for it, so moving
  it costs more than it gives.

## Findings

Paths under `skills/spec/tools/`. All verified in 2.102.0 unless marked.

| # | Finding | Severity | Signal | Raised by | Applied |
|---|---|---|---|---|---|
| 1 | The claim and the row carry two ids, so `releaseEndedClaims` finds no row, invents a local session that is gone and frees a running phase (`crew/settle-ended.ts:46`, `crew/claimant.ts:17`). Rule run on a made-up row: no match | critical | consensus | Linus, SpaceX, DX | one id, phase 1 |
| 2 | `arrived` overwrites `Worker.session` with the host's id (`crew/rules/worker-life.ts:82`), which brings finding 1 back | critical | consensus | all five | `arrived` keeps it, task 1.6 |
| 3 | A launch that stops after its claim keeps the claim for good: the row is withdrawn, its liveness unknown, every start refused, give-up not allowed (`settle-ended.ts:53`, `worker-life.ts:15`, `crews.ts:180`) | critical | consensus | adversarial, integration, code quality | a row that left counts as ended, task 1.7 |
| 4 | "Done" ends the worker before its tasks are ticked, and the same tick offers the phase again (`crew/actions/tick.ts:31`) | critical | unique-insight | SpaceX | carrying runs first, an end is saved after delivery |
| 5 | A stopped or moved phase starts again on the Mac by itself (`crew/closed-work.ts:56`, `worker-ports.ts:131`) | high | consensus | adversarial, integration | stop stands down, a move is saved on the row |
| 6 | The launch refuses its own claim: the second look rejects any claimed phase (`commands/crew/start-check.ts:151`) | high | unique-insight | integration | second look before the claim |
| 7 | A cloud worker without a slot still uses one, and counts against the crew's limit (`slots.ts:98`, `crews.ts:171`). Rule run: 5 free, not 6 | high | consensus | Linus, SpaceX, DX, integration | both count by place; two more counters named |
| 8 | A late push brings a closed worker back (`crew/actions/close.ts:41`) | high | consensus | Linus, SpaceX, DX | a row that left is never running |
| 9 | Second lifecycle and second message slot beside the existing ones; takeover and transition checks don't see them (`worker-life.ts:9`, `:32`) | high | consensus | principal, code quality, prior art | reuse both |
| 10 | The cloud host can't answer `find`, `list`, `findSend`, `stop`, `lastWords`; an `absent` start is given up after two minutes, not fifteen (`worker-life.ts:64`) | high | consensus | all five | host in two halves |
| 11 | Every cloud worker is shown as `cloud` (`worker-ports.ts:108`), so a message can reach the wrong one | high | consensus | prior art, adversarial | one short unique id |
| 12 | "Fails to compile" is false for `=== "claude"` comparisons | high | consensus | principal, code quality, integration | records, host methods or checked switches, held by a test |
| 13 | The simulator releases claims by a loop of its own and skips unknown sessions (`tests/simulator/computer.ts:121`); the crew's rule isn't callable yet | high | consensus | SpaceX, DX, code quality, adversarial | extract the rule first, task 1.5 |
| 14 | Notes are lost behind a blank line before `Co-Authored-By`, and a merge has none (tried in git) | high | consensus | Linus, SpaceX | contract rewritten |
| 15 | The commit that confirms a message can be a merge, which the reader skipped | high | unique-insight | adversarial | merges are read for their notes |
| 16 | Work pushed for an unfinished task was dropped at a stop | high | unique-insight | adversarial, founder | the last tip is carried on every close |
| 17 | The order of ticks, publishing and merging had no home; a script can't fix a conflict or a red gate | high | consensus | Linus, SpaceX, DX | who-does-what table; the worker merges and runs gates |
| 18 | Raising the oldest writer does nothing on moved computers, and at release would stop everybody (`old-files/claims-and-changes.ts:77`) | high | consensus | Linus, SpaceX, DX, founder | first cloud launch, after every refusal |
| 19 | Phase 5 mixed two question stores; an answer on the board page would never be sent (`commands/question.ts`) | medium | unique-insight | prior art | the board's question document, whoever answers |
| 20 | A plain push could restart the checks of a PR in review (`publish/push.ts:33`) | medium | unique-insight | prior art | `recordTick` and `pushGateOn` |
| 21 | Two more judges take a cloud claim for a gone session (`claims/live.ts:36`, `claims/snapshot-status.ts:16`), and `sessions/dropped-changes.ts:26` (this one unverified) | medium | consensus | integration, code quality | one helper in `runtime/identity.ts` |
| 22 | Approvals and moved tasks can never be named by a commit, so "done" never holds | medium | unique-insight | adversarial | left out of the check, asked as their question |
| 23 | Another lane landing first counted as a failure and would ask Anton | medium | unique-insight | principal | goes back without counting |
| 24 | Merge-back's lane lookup and recording live in `commands/` and answer with text (`commands/merge-back.ts:39`) | medium | consensus | principal, code quality | typed results first, task in 4a |
| 25 | A push wakes nobody: sync reads checked-out branches only (`sync/keep-current.ts:111`) | medium | consensus | Linus, SpaceX | live cloud branches join the round |
| 26 | Two branches can both raise `SCHEMA` to 12 without a conflict, and one column never appears | medium | unique-insight | integration | next number at merge, with a test |
| 27 | Phases 2 and 3 can't pass `verify` alone: unused files (`knip.jsonc`). Knip not run | medium | unique-insight | code quality | listed until their caller comes |
| 28 | A terminal opened with `Bun.spawn` goes around the fakes, and a test could start a paid session | medium | unique-insight | prior art | injected, through the send gate |
| 29 | The CRM trial names `Spec-Launch` and not `Spec-Session` | medium | consensus | principal, integration, adversarial | told the CRM session |
| 30 | Weekly limit read from one fixed folder; several Claude folders exist | medium | unique-insight | prior art | read per folder |
| 31 | Nothing says which phases can't run in the cloud | medium | unique-insight | prior art | `cloud: false` in the phase file |
| 32 | Delivery can outlive its lease or its tick | medium | unique-insight | adversarial | lease for delivery only, one per tick |
| 33 | A handed-off crew's cloud workers hold the shared limit | medium | unique-insight | integration | closing needs no owner; the refusal names the crew |
| 34 | A lost start had no way out, and the first push could come after the wait was over | medium | consensus | founder, Linus, DX, adversarial | an empty first commit |
| 35 | Hand-off notes had no way to the board; cloud branches were never removed; a tip can be missing in this clone; `cloud.ready` had no home in settings; the brief's parts are in `context/` | low | unique-insight | principal, integration, code quality | each in `technical.md` |
| 36 | Words people see: "step 3 of 5", "stays taken", a link as a chore | low | unique-insight | founder | `design.md` |

## Rejected or unverified

- **Move phase 8 to its own spec** (Linus, DX, founder, principal): see above.
- **Make every crew's tick carry every cloud worker** (integration, in part): carrying sends work, and only the owner may.
- **A `Record` of host traits as the only allowed form** (code quality): a host method or a checked switch does the same job.
- **Stage saved as `delivered` and `closed`** (council): superseded by finding 3, which shows that it blocks a phase for good.
- **Phase 2 waits for the CRM trial** (founder): the reader is small and pure, and the trial uses the notes as this review left them.
