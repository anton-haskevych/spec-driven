# Phase 4 preflight: the hold at every start and push

## Findings that change the plan

1. **`launchCheck` doesn't run before a picked phase is placed.** `launch-session.ts:99` skips it when the tick picked the phase, so the tick would cut a tree and then refuse. Both paths share `selectWork`. The rule goes there, once.
2. **A waiting tick would hold the spec forever.** `crew continue` refuses any queued change of its spec (`commands/crew/continue.ts:99` → `crew/worker-progress.ts:28`), and only `crew continue` ends the hold. A tick that waits for the release must not count there.
3. **A tick that waited would bring the old branch back.** Once the next branch exists the release is gone, and the queue pushes the commit to the old name (`publish/push-commit.ts:11`). The PR filed under its number still names that branch (`plan/ops/spec-branch.ts`), so this can be seen and refused.
4. **After the merge nobody knows which groups ship alone.** `shipAlone` goes with `specBranch` (`plan/pr-sync.ts:181`). The table says such a phase goes on also when sealed. The seal has to keep the list.
5. **The crew receipt is written inside `take()`** (`claim.ts:108`) and is create-only (`crew/claim-recovery.ts:59`). A claim taken back afterwards would spoil the next one. Bind after the hold was asked.
6. **`releaseExactClaim` leaves a ref behind** when origin holds this session's earlier claim with another time (`sameClaim`). `mirrorRelease` goes by session and holder, and keeps the local file when origin doesn't answer.
7. **"Can't read the release" would turn an offline tick into a refusal.** Today it is queued (`plan/record-tick.ts:62`). For a push, unread has to count as offline.
8. **More pushes than the contract lists:** `resolve-docs`' catch-up, `plan revise --apply` with files, and `crew start`, which cuts a missing branch again (`commands/crew/spec-branch.ts:108`).
9. **`specBranchPlan` also serves `crew start`.** Removing `release` there would let a start drop somebody's request. `startPlan` refuses first.

## Design against the canon

- **Policy and detail.** `crew/rules/release-hold.ts` decides from facts. `plan/release-request.ts` reads. `plan/push-gate.ts` turns both into one function `(branch) => hold | undefined`, which `publish/` and `pr/` receive without knowing why. `plan/` imports the rule, not the crew: `recordWorld` lives there and every tick goes through it, so a gate built in `commands/` would need passing through nine callers.
- **One gate for every push.** Callers never decide whether a branch needs asking. The gate does, from the name. Lanes cost nothing.
- **A queued tick asks the record it is about to write on.** That view was just fetched, so a second read would only be older.
- **Required, not optional.** `gate` has no default in `pushBranch`, `pushCommit`, `openSave`, `pushLane` and `stage`.

## Amendments

1. `ReleaseRequest` in `plan/docs/release-doc.ts`, with `sealed.shipAlone: string[]` added. `SpecDoc.release` reads it. `RELEASE_LAYOUT = 6` becomes readable here, so a sealed test record is one this version accepts. Raising it stays in 4a.
2. `mayStart`, `mayPush` in `crew/rules/release-hold.ts`, both returning a reason or nothing's wrong. `mayPush` gets one more fact, the branch that replaced this one.
3. `readRelease(git, deps, spec, now)` retries a busy board ref and returns the published plan with the reading.
4. `commands/claim-hold.ts`: ask, take back, and what to say. `claim.ts` asks after the ref push, then binds, records the PR claim and pushes.
5. Unread and already this session's: refused, but the claim stays. Taking it from a worker in the middle of its phase over one failed read helps nobody.
6. If a claim can't be taken back because origin doesn't answer, claim and reservation both stay, and the reply says how to go on.
7. `selectWork` drops held phases before placing, with one line per spec. `startIndependent` asks only for a launch. A claim is asked after its push.
8. `offline` in the queue gets `waits: true`: the entry stays with its reason, the ones after it go on, and `record status` shows it to its session.
9. `unpublishedPlan` skips such an entry. `close-check` still names it.
10. `startPlan` refuses while a release exists, and a missing branch isn't cut again.

## Defaults applied

- A task phase (`code: false`) isn't held. It pushes nothing to the branch.
- A replayed tick never counts as the sitter's.

## Forks for you

None.
