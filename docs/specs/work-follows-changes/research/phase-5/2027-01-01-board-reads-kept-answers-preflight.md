# Phase 5 preflight

Paths are relative to `skills/spec/tools/`.

## Findings that change the plan

1. **The line needs no new case.** The phase names `crew/release-check.ts`, `tick-ports.ts` and `tick-world.ts`. They only pass `owedMerges` on. Which merges a tick will record is decided where they are worked out (`board/load.ts:191`), so that is where "nobody asked yet" belongs. `mergeWaitLine` then says the right thing unchanged.
2. **"An answer is missing" has to be asked per phase.** A note per spec would also count a question about another PR. Taking "unknown" for "yes" and running the same rules asks exactly this: could this phase still be proven? An open task alone, or a PR without a head, stays unprovable either way, and `mergeProofs` (`plan/delivery-history.ts:113`) only gains proofs when an answer turns to "yes".
3. **The stamp alone doesn't say that a settle found out.** After a failed Git the row has today's stamp, and the advice to drop the dependency would show. `judged_projects` needs `unsure`, as `technical.md` plans.
4. **"Current" must come from the same look as the PRs and the board** (`sync/shared.ts:50`), or a settle between two reads makes the wrong line.
5. **A project lookup is two Git processes** (`workspaces/clone-hub.ts:14`). `readShared` has the project already.
6. **A kept answer is saved again when it is read** (`plan/git-answers.ts:98`). A board load writes nothing.
7. **A pinned main goes stale when a command fetches it** (`plan/merge-evidence.ts:30`). After a fetch the tip has to be read again, or a merge that just arrived reads "no".

## Canon

- SRP: the rule "what will a settle record" changes with the settle, the wording with the overseer. They stay apart.
- DIP: whoever must not ask gets no Git. `keptAnswers` takes a store and a main, so the compiler shows it.
- Size: `board/load.ts` is at 244. The new part gets its own file.

## Amended plan

1. `plan/git-answers.ts`: `keptAnswers(main, store)` without Git. The book uses the same lookup. Only asking readers save an answer again.
2. `sync/judged-projects.ts`: column `unsure` (`SCHEMA` 36), set when a settle ended as failed. `isJudged(db, project)`: today's stamp and not unsure. `sync/shared.ts` gets `project` and `isJudged` in its one look.
3. `board/seen-merges.ts`: `seenMerges(world, shared)` works out both lists from kept answers, with the hub's main. While the project isn't judged, "unknown" counts as "yes" for owed merges. `isAncestor` keeps "no". `board/load.ts` calls it and loses `gitAncestry` and `gitMergeEvidence`.
4. 6.4: `plan/answers-here.ts` has the store of this clone's project for a command: it opens the hub per question and is absent without an origin. `gitMergeEvidence` asks about main's tip and reads it again after a fetch. `localHeads` and the stale question of `continue` and `pr-sync-send` use the same answers. `own-tree-facts` stays with Git.

First test: `manyFolders` with merged PRs, one on a spec branch of its own. The load of that board starts as many Git processes as without them. Run: `bun test ./skills/spec/tools/tests/simulator/one-search.test.ts`. Expected to fail with `merge-base` calls.

Then: a fresh merge nobody judged is owed, a judged one without proof isn't, a failed settle leaves it owed. A second command asks nothing. A merge that arrives with the fetch is "yes".

## Defaults applied

- After main moved, an unproven merge with added code says "a tick records it" until the next settle. It ends by itself.
- `mergeWaitLine` keeps its text in every case.

## Forks for you

None.
