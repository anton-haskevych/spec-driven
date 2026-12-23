# Phase 6 recon — one sync per project

Paths start at `skills/spec/tools/`. Two Sonnet explorers plus own reading, code at `e75d19ee`.

## The seam

**Who polls the remote today**

| Loop | Remote reads | Every |
|---|---|---|
| `crew wait` (`commands/crew/wait.ts:23` → `crew/wait-project.ts:92` → `crew/wait-loop.ts:86`) | `advertisement` (`crew/wait-board.ts:74`, `ls-remote` record and claims), a record fetch when the tip moved (`:103`), `observePrs` for watched PRs (`crew/wait-pr.ts:35`) | 60 s |
| Coordinator (`crew/coordinator.ts:86-98`) starts a child per due crew, the child runs the same `watchProject` through `checkRun` (`commands/crew/coordinator-signals.ts:53`) | the same, only the `ls-remote` shared between siblings (`commands/crew/monitor-batch.ts`) | 20 s local, 60 s remote |
| Page (`page/refresh.ts:36`, `page/serve.ts:61`) | `fetchRecordTip` (fetch and `ls-remote`, synchronous, blocks the server), then a whole board load | 5 s, load every 60 s |
| `pr wait` (`pr/babysit/wait.ts:36`) | `gh pr view` with CI. Nobody else reads CI | 30 s |

**What the wait compares with.** The tick saves facts in the run file (`sampleDecision`, `crew/wait-project.ts:58`): `board …`, `remote …` (claim commit), `review <n>`. They come from the tick's own live reads. A hub that is older than the tick would look like a change, so a comparison needs a fetch that began after the tick's sample.

**Record writes.** Every write goes through `writeRecord` (`record/write.ts:36`). Two callers replace `port.push` (`commands/crew/continue.ts:60`, `plan/revision/publication.ts:73`), so the place after `landOnRef` returned `landed` is the one that sees all of them. One write is one commit. Author is Git's own, message is `record: tick fast-spec-operations 2.7`, the session is only in the `sessions/<ref>.json` file of the same commit. 690 commits so far, linear.

**Claims.** Only `pushClaim` and `deleteClaim` (`claims/remote.ts:26,34`) write claim refs. Take, withdrawal after a release hold, release, settling and recovery all end there.

**Main folder.** `syncMain` (`publish/sync-main.ts:22`) with `pinned`, moving through `core/fast-forward.ts`. It refuses local code commits before asking whether their content is already in main.

## Reuse

`observePrs`, `originClaimListing` and `decodeOriginClaimListing` (split the network part off), `directRecordTip` and `moveTracking`, `viewOfTexts` and `planSourceOf` for facts, `boardFacts` unchanged, `mergeTree`, `loadWorkspaces`, `hub/change.ts`, `hub/events.ts`.

## Tried in a scratch repository

- One `git ls-remote --symref origin HEAD <record> 'refs/spec-claims/*' refs/heads/main refs/heads/<feature>` answers everything Git knows at once, the default branch included. Missing refs are just absent.
- `merge --ff-only` refuses an edit that equals the target. After `git add` of exactly those files it moves and leaves other edits alone. Works for untracked files and names with spaces and accents.
- After a squash merge, `merge-tree <squash commit> <local main>` gives the squash commit's own tree. On the tip itself that fails once main edits the same lines again. So each new commit on main is a candidate, not only the tip.
- `reset --keep` moves there and keeps other edits.

## Testing-issue estimate

First test: `sync-round.test.ts` on a temporary hub (`tests/hub-fixture.ts`) with a remote in memory. Three commits on the record by two authors, one round, expect the documents, the tip and three events with their authors. Then the round that slept: take the lease, fetch, let the clock pass and another holder take it, apply, expect nothing changed. Command: `bun test ./skills/spec/tools/tests/sync-round.test.ts`.

Obstacles:
- No fake origin is shared by two clones or two machines, and no fake can walk commits or lose a reply. A small one for this purpose is easier than stretching `fake-ref.ts`.
- `tests/crew-wait-project.test.ts` (292 lines) and `crew-edit-wait.test.ts` count exact `ls-remote`, `fetch` and `gh` calls. They need the hub as their seam.
- Nothing opens the hub in production yet. Tests that reach it must not touch `~/.spec-driven`, so the test preload sets `SPEC_HUB`.
- `hub/change.ts` stamps events with `Date.now()`. Leases and fetch times take the time as an argument.
- `fast-check` is not installed. Phase 4 adds it at the same time.
- Near 250 lines: `commands/claim.ts` 240, `board/load.ts` 236, `crew/wait-project.ts` 200.
- Pushes without a time limit: `publish/publish.ts:42`, `publish/push.ts:87` and `publish/save-send.ts:75` when hooks run.
