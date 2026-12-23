# Phase 4a recon: from the request to the next branch

Paths start at `skills/spec/tools/`. Read on `d52e1abd`. No tests were run.

## The seam

**Today's path to the final PR.** `crew tick` (`commands/crew/tick.ts`) prints `PR moment` through `deliveryNotices` (`commands/crew/delivery.ts:39`) once every phase of the group is done. The overseer runs `crew launch babysit <spec> default` (`commands/crew/launch-session.ts`, `unfinishedFinal`). The sitter claims `pr-default` and runs `pr open` (`pr/actions/open.ts`). After the merge the overseer runs `crew continue`.

**Blocks an early release today**

| Where | What |
|---|---|
| `commands/crew/unfinished-final.ts`, `pr/actions/open.ts` (`deps.unfinished`) | Refuse while a lane phase is open |
| `context/babysit-pack.ts:41-54` | Lists open phases and tells the sitter to stop |
| `commands/crew/delivery.ts:39` | Says nothing about the final group while a phase is open, also about a dead sitter or a review |
| `pr/actions/hold.ts:51` | Writes a review section for every unshipped phase |
| `commands/crew/spec-branch.ts` | `crew start` on another machine refuses a request without a shared branch |
| `commands/crew/tick.ts` `finishRun`, `crew/wait-board.ts` | Don't know `release` |
| `commands/crew/continue.ts` | "Nothing left" leaves `release` in place |
| `commands/record-export.ts` `--unjoin` | Deletes a spec with a release |
| `commands/crew/targeted-launch.ts` `reviewFor` | Looks for the review on the lane's branch. A review on the final PR reaches nobody by itself |
| `board/record-rows.ts:18-23` | Advises on a closed PR without knowing the release |

**No problem found:** the claim of `pr-default`, placing its tree, `close-check`, `graph/nodes.ts`, record upgrades.

**A sitter counts as one on every push.** `plan/push-gate.ts` says `sitter` for whichever command pushes from its folder. `claim take` pushes too (`commands/claim-push.ts`), so a stale checkout ahead of the seal would move the branch just by claiming.

**After the merge is recorded** the lanes become groups of their own (`pr/groups.ts:61`). A finished phase the PR didn't carry then prints `PR group ready`, although it waits for the next branch.

## Reuse

- `checkRelease` for contents. `phases` of an eligible answer are already `DeliveredPhase[]`, what the PR document wants.
- `branchPushPlan` with a wider range closes a gap in the saved pushes: `branch-changes.ts` reads the chain back from the tip. The same write can move the seal.
- `continueOwned` for the continuation, `archiveGroup` for a closed PR, `observePrs` for the PR, `appendReceipt` for "launched for review N".
- `crew continue` is the pattern for a controller-bound action. Register in `commands/crew.ts`, `runtime/codex/crew-request.ts`, `crew/spec-scope.ts`.
- `tick.ts` already reloads the world after a released claim. A release step needs the same.

## Testing estimate

- **First test**, pure: `tests/release-step.test.ts`. Given a request and a check with a running worker, the next step is `wait` and names the phase. With the worker gone and the contents eligible it is `seal`. `bun test ./skills/spec/tools/tests/release-step.test.ts`. Fails because the rule doesn't exist.
- One real-Git file for the whole path, on `release-repo.ts`. Gaps: a GitHub fake that remembers (create, then view, then merged), a run file, the merge helper `releasesOf` is local to `release-contents.git.test.ts`.
- A new `*.git.test.ts` needs an allowlist entry and the cap raised to 71.
- Near 250 lines: `commands/crew/tick.ts` (225), `launch-session.ts` (250), `tick-selection.ts` (218), `plan/pr-sync.ts` (213), `crew/read-release-contents.ts` (188), `pr/actions/open.ts` (169), `continue.ts` (183).
- Pinned wording: `crew-one-spec-wiring.test.ts` (§7), `commands-table.test.ts` (every named command exists).
