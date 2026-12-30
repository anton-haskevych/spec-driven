# Phase 7 preflight: the rest behind the ports (2026-12-29)

## Findings that change the plan

1. **`technical.md` wants `LocalGit.run(verb, words, options)`.** About 390 lines would change for their looks, which the phase forbids. `Git.run` can take the same words as today when its type lists the local verbs (`core/local-verbs.ts`) and Git's own options. That leaves about 40 lines to change, and they are the ones that go out.
2. **Two types passed down everywhere** (`Git` and one that may go out) would put the wider one into about 110 files outside the adapters, because `recordPortsOf` and `pinDefault` are called there. The list of who may go out would say little. One named step at the place that goes out says more: `remoteGit(git)`, which the lint rule counts already.
3. **`localGit` changes the environment** (`core/local-git.ts:22`). Giving it to every caller could break `worktree add` in a partial clone and hooks that fetch. The type needs no environment. It stays where a read must not start a lazy fetch.
4. **`join`, `record export` read from origin because nothing refreshed the hub before them.** Their `needs` has to change together with the read.
5. **`continuation-plan` is part of a release** and has to see its own writes. Releases stay live by the approved list. Its reason changes, its read doesn't.
6. **`save.ts:113`** asks whether its own push landed, for a revision that is published together with files. That is publication.

## Working plan with amendments

1. **`Git` is the local one.** `Git.run` and `Git.out` take `LocalWords`. `Git` gets a second function for the remote words, which only `core/remote-git.ts` and the adapter folders call. Everybody else calls `remoteGit(git)`. The lint rule names the function, so a call outside is counted. `localGitAt` goes, `resolve-docs` uses `gitAt` on `localGit(runner)`.
2. **`defaultBranch` leaves `core/run.ts`.** Order: origin/HEAD, then the name in the hub, then `gh`. A variant without `gh` serves those who only show or save.
3. **Show from the hub:** `kept-work` through `listedOrigin`, where a tip that isn't here stays "not fully read". `join` of a spec that is on the board answers from the hub.
4. **`record export` and `join --tidy`** read the hub after a fresh look, and keep `live` and their comparison at the write.
5. **`shared-lane`** reads tips and claims from the hub. A branch that was never listed holds the start.
6. **Tests:** cases of the five real-Git files that no unit test covers move to fakes, the rest goes, and the cap falls.
7. **The list:** each reason names one of the approved kinds. "until phase" is gone.

## Checked against the rules

- **Dependency rule:** the way out stays in `core/remote-git.ts`, `sync/`, `publish/` and `record/ref.ts`. `defaultBranch` reads the hub, so it can't stay in `core/`, because `hub/` imports `core/`.
- **Guard blindness:** the lint rule doesn't see words in a variable, such as `pinSteps` (`publish/snapshot.ts:65`). The type does. The rule doesn't see `git.<remote function>` until its name is added, so both come in one commit.
- **Size:** `crew/shared-lane.ts` and `commands/crew/continue.ts` stay under 250 lines.

## Defaults applied

- `join` answers "already on the board" from what this computer heard last. Someone who took it off seconds ago elsewhere is the only one who could tell.
- The environment of `localGit` stays where it is.

## Forks for you

None.
