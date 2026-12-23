# Phase 4 recon: the hold at every start and push

Paths start at `skills/spec/tools/`. Read on `ab6d8d37`. No tests were run.

## The seam

**Claim.** `commands/claim.ts:42` loads the world from the local board copy (`claims/world.ts:94`, `fetch: false`), reserves (`crew/independent.ts:103`), writes the claim file, pushes the ref (`claims/remote-take.ts:46`), binds the crew receipt (`claim.ts:108`), then pushes the branch (`commands/claim-push.ts:9`). Every claim on both hosts ends here: Codex through `ordinary-work.ts:146` and `ordinary-crew.ts:203`. The hold belongs between the ref push and the receipt.

**Starts.** Tick picks and `crew launch execute` both go through `selectWork` (`commands/crew/tick-selection.ts`). `launchCheck` calls it too. `launch execute` asks `startIndependent(.., false)`. Babysitters and resumes pass neither, and need neither.

**Pushes.**

| Push | Can reach the shared branch |
|---|---|
| `publish/push.ts` `pushBranch` from `claim-push`, `push`, `record-tick`, `pr/actions/open` | Yes, when that branch is checked out |
| `publish/merge-back.ts:80` | Always |
| `publish/save-send.ts:57`, steps `branch`, `final` | Yes |
| The same, step `catch-up`, from `resolve-docs` | Yes. **Not on the contract's list** |
| `plan/revision/publication.ts:52`, `plan revise --apply` with files | Yes, current branch. **Not on the list.** It can't create a branch |
| `publish/push-commit.ts`, a tick sent later | Yes, whatever branch its evidence names, from any folder |
| `crew/spec-branch-start.ts:88` | Creates it, also again when it is missing (`commands/crew/spec-branch.ts:99`) |

**After the merge is recorded** `specBranch` is gone, so the layout is per group, no branch is a lane, and `push`, `publish-docs`, `resolve-docs`, a tick, a claim and a queued tick from the old folder each bring the deleted branch back.

**Release field.** Spec writes are patches on raw JSON, so an unknown field survives them. `readSpecDoc` drops it from the typed document, so older versions never see it.

## Reuse

- `readPlansWith` (`plan/read-plans.ts:153`) for the fresh read, with a command's seams.
- `mirrorRelease` plus `releaseClaims`, which `claim release` already uses, to take a claim back.
- `systemClaimsHere` and the branch check in `commands/push.ts:35` for the sitter.
- `specOfBranch` (`trees/naming.ts`) for the branch names.
- The queue's `offline` outcome for a tick that has to wait.

## Testing estimate

- First test: the rule table, pure, in `tests/release-hold.test.ts`. `mayStart` with a sealed release and a new claim must refuse. Command `bun test ./skills/spec/tools/tests/release-hold.test.ts`. It fails today because the rule doesn't exist.
- Pushes: `fakeCheckout` has a fake record. `LaneGit` in `branch-pushes.test.ts` fakes the lane's Git.
- The race needs two clones of one origin through `claimCommand`. Nothing like it exists. Closest: `claims-remote.git.test.ts` with `pushClaim`. A runner that acts just before a push gives a fixed order. Codex runs in process with `withSessionHost` and `CODEX_THREAD_ID`.
- `release-repo.ts` puts a spec with lanes on a real origin and can write any document.
- `claim-command.git.test.ts` has no board, so "no record" must mean "no release".
- `plan-ops-tick.test.ts:86` wants no Git call for a tick the plan refuses.
- A new `*.git.test.ts` needs an entry in `tests/real-git/allowlist.ts` and a higher cap.
- Near 250 lines: `commands/claim.ts` (214), `record/outbox.ts` (246), `commands/crew/tick-selection.ts`, `commands/crew/launch-session.ts` (250).
