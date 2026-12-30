# Phase 7aa recon: claims are taken here first (2026-12-30)

Read by the lead, with two explorers (who relies on claims, tests and simulator). Paths are relative to `skills/spec/tools/`.

## The seam

`claim take` → `dispatch.ts:122` (`needs: fresh`, so it waits for GitHub) → `commands/claim.ts` → `claims/world.ts` → `takeCommand` (`commands/take-claim.ts:45`). It then goes out up to five more times: `startHold` before a take-over (`:67`), the push (`claims/take-claim.ts:47`), `startHold` again after it (`:79`), `hasBranch` for a take-over (`:188`) and the branch push (`commands/claim-push.ts:26`).

`claim release` → `commands/release-claim.ts:25` deletes the ref while the caller waits, unless its session has unsent changes or is closing. Then it only writes a row in `closings`, and `sync/give-back.ts` does the rest after the session's changes and commits. That second path is already what this phase asks for.

`takeOnRemote` has two production callers: `claim take` and `crew/claim-for-worker.ts:38`, the cloud start. The cloud start needs the claim's ref at an exact commit (`commands/crew/cloud-steps.ts:77`, `crew/prepare-cloud-branch.ts:64`).

## What a claim that only this computer has would break

1. `storeClaims` (`claims/claim-store.ts:43`) deletes every row of `claims` that origin doesn't list. Installed older versions do that on the same hub, so guarding it in this version is not enough.
2. `claim_attempts` can't hold it either. An older sender forgets an attempt that is not on origin after two minutes (`sync/settle-attempts.ts:32`) and never pushes one.
3. An empty commit id means "no origin" (`claims/claim-row.ts:21`), and `releaseOnRemote` answers "gone" for it without asking.
4. The release handshake: a release is written first and reads the claims on origin then (`crew/read-release-contents.ts:184`), a claim is on origin first and reads the release then (`plan/release-request.ts:48`). One of the two always sees the other.
5. A claim commit is an object of one clone. The sender can run in another one.

Nearly all readers go through `claimsIn`. Six read the table with SQL of their own: `sessions/listeners.ts:48`, `sessions/board-now.ts:51`, `sessions/phase-folders.ts:79,158`, `sync/turn-ended.ts:26`, `crew/overseer/crews-of-chat.ts:33`, `sync/round.ts:50`.

## Reuse

- `sync/sender.ts` with its turn, pauses and retries. Starting it without a turn waits behind the sender of an older version (`commands/release-claim.ts:78`).
- `closings` for everything that is given back.
- `holderNews` (`sessions/news-rules.ts:74`) tells a session that somebody else has its phase, by comparing rows. `lostPhaseOf` then stops its ticks, pushes and commits.
- `newsWrittenFor` (`sessions/dropped-changes.ts:22`) tells one session a sentence. `keepUnsaid` (`crew/run-notes.ts:39`) does it for a crew's overseer, at its next tick. The crew's wait wakes when a session of another computer appears on the spec (`crew/wait-shared.ts:58`).
- `SettlePorts.mayKeep` (`sync/sender-ports.ts:89`) asks the release on origin, for a claim that is there.

## Testing estimate

- First test, in `tests/simulator/two-people.test.ts`: with the line down, Anton takes a phase and is told that it is his, another session here is refused, and after an hour the claim is on origin. Expected failure now: "Nothing was taken". Command: `bun test ./skills/spec/tools/tests/simulator/two-people.test.ts`.
- `tests/simulator/told-about-claims.ts` and `two-people-checks.ts` say today that origin must have a claim as soon as a session hears of it. Both need the state "taken here".
- The simulator can't crash between saving and sending, and its longest pause is five minutes.
- `tests/take-claim.test.ts:64` pins the opposite of this phase. `claim-command.git.test.ts:174,300`, `no-waiting.test.ts:157`, `assigned-claim.test.ts:13` and `claim-continuation.test.ts` change with it.
- `lint/exceptions.json` lists `claim take` and `claim release` under `waitFirst` and four command files as going out.
- `hub/schema.ts` has 252 lines. The claim tables move to a file of their own, as `document-tables.ts` did.
