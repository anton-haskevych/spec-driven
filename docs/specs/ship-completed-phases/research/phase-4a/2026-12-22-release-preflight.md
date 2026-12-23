# Phase 4a preflight: from the request to the next branch

Paths start at `skills/spec/tools/`. The amended plan is at the end.

## Findings that change the plan

1. **A claim would move a sealed branch.** `plan/push-gate.ts:21` answers `sitter` for any push from the folder that holds `pr-default`, and `commands/claim-push.ts:19` pushes right after that claim. A stale checkout ahead of the seal changes GitHub before anyone looked at it. Only `spec.ts push` may speak for the sitter.
2. **A finished phase that isn't on the branch is silently left out.** `crew/rules/release-contents.ts` returns nothing for `done` with `onBranch: "none"`. The contract wants it brought in first. An old merge without saved proof looks the same (`crew/read-release-contents.ts`, `shipped` asks `phaseMerged` only), so blocking on it alone would hold such a spec forever. Ask `phaseShipped` with the PR documents too.
3. **The seal can't ride on `sealed.head` alone.** `commands/push.ts` saves who pushed through the queue. Until that entry lands, head and seal differ without any foreign commit. The seal has to move in the same op, and an unsent entry has to read as "wait", not as "foreign".
4. **`pr/` may not import `crew/`** (`tests/runtime-boundaries.test.ts`). The opener gets the release through `OpenDeps`, as it gets `unfinished` today.
5. **The continuation needs the run's lock,** and a tick already holds it (`commands/crew/tick.ts` `withControl`). Calling `continueCrew` from there answers "changed". Its inner function has to be shared.
6. **A board read can record the merge first** (`loadBoardInputs` syncs sightings). `specBranch` and `layout.finalPr` are then gone before the release step runs, so the step must work from `release` alone.
7. **`tick.ts` 225 and `launch-session.ts` 250 lines.** The driver gets its own file. The tick gets one call.

## Canon against the plan

- **Who owns what.** What comes next: `crew/rules/release-step.ts`. What a write looks like: `plan/ops/release.ts`. When it runs and with which facts: `commands/crew/release.ts`. GitHub writes stay in `pr/actions/`. Dependencies point from commands to rules and plan, never back.
- **SRP.** `nextPrProblem` decides about a branch whose PR merged. A sealed release is another reason to open, so it is another function.
- **OCP.** A new wait is a new step kind. The `switch` over kinds has no default, so a forgotten one doesn't compile.
- **DDD.** Use the contract's words: request, seal, finish, sitter. "Interim" appears nowhere in code.
- Clean Architecture rows beyond the dependency rule are inert.

## Guards

- The purity check scans `crew/rules/**` transitively, so the new rule is covered. It must import types from files that load nothing.
- `commands-table.test.ts` checks that a command named in a mode file exists. It doesn't check flags.

## Defaults applied

- Its own action `crew release` with ask, `--stop` and `--explain`, instead of an option on `crew launch babysit`: a request exists before there is anything to launch.
- The tick prints the launch line for the sitter and doesn't start it, as for every PR today. The overseer keeps ship mode and the deploy check.
- A background pass takes no release step. It leaves the owner a decision line, which wakes the owner's wait.

## Forks for you

None.

# Amended plan

Goal: one request to the overseer ends in one PR with the finished phases, and in the next branch after its merge, with a way out of every wait.

**One rule decides the next step.** `crew/rules/release-step.ts`, plain function `releaseStep(facts) -> Step`. Facts: the request, the contents check, the branch tip, the PR as GitHub shows it (or none / unknown), whether a sitter is at work, whether the run is paused. Steps:
| Situation | Step |
|---|---|
| unsealed, a worker or claim can still push | wait, name it |
| unsealed, blocked by a partial phase or a finished one never merged back | `finish` those phases only |
| unsealed, reconcile | ask the overseer, name commit/lane |
| unsealed, nothing new | end the request |
| unsealed, eligible | seal |
| sealed, no PR: branch tip or contents differ from the seal | drop the seal |
| sealed, no PR, no sitter | launch the sitter (a line for the overseer, like `PR moment`) |
| PR found on the branch, number not saved | save it |
| PR open | report; foreign head → name commits, stop; review asked for changes → one line per review id |
| PR closed | stopped, ask once |
| PR merged | record it, continue; nothing left → end the request |
| unknown | wait, say since when |

**One driver.** `commands/crew/release.ts`: `advanceRelease(root, spec, …)` gathers facts, runs the step, repeats until the step only waits. Called by every normal tick of a running spec run before refill (then the world is loaded again) and by the request command. A paused run and a background pass do no steps; a background pass leaves the owner a decision line.

**One command for the overseer.** `crew release --spec <spec> --controller <c>` = ask (idempotent: an existing request or open PR is reported). `--stop` = cancel, or carry on without a closed PR (files it as `pr<N>`). `--explain <from>..<to> --by <phase|pr>` = say whose commits are; saves the missing push entry, and with `--by pr` moves the seal. The contract asked for an option on `crew launch babysit`; a request exists before there is anything to launch, and needs two more verbs.

**Writer.** `plan/release-request.ts` gains direct conditional writes (ask, finish, seal + layout 6 + shipAlone, drop seal, save number, end, end + file closed PR). Plans live in `plan/ops/release.ts`.

**Seal moves with the sitter's push** inside `branchPushPlan`: same op, only when `sealed.head === from`. It is a queued intent; a lost write is replayed. Until then the tick sees head ≠ seal: it asks the local queue / a live sitter before it calls the head foreign.

**Only `spec.ts push` speaks for the sitter.** claim, publish-docs, tick and open from its folder count as "other", so a stale checkout moves nothing.

**`pr open`** for the shared branch while a request exists: needs a seal, HEAD == sealed.head == origin's branch, contents check eligible with the same phases. Title, body and `delivery` from the check. Re-reads origin's branch right before create, compares the PR's head right after, saves `release.pr`. Mismatch before create drops the seal.

**Readers:** babysit pack and `pr hold` list the sealed phases. `crew wait`: `release` is a fact, its PR is watched without a hold label once no sitter works. `finishRun` waits for the end of the request. `crew start` adopts a request. `record export --unjoin` refuses. delivery.ts leaves the spec to the release while one exists.

**Order:** (1) rule + writers + seal moves; (2) `crew release`, tick, opener, pack → 4.3, 4a.1; (3) PR states, review, waits → 4.4; (4) merge, continue, takeover, stop → 4.5; (5) full replay both hosts, docs → 4.6.
