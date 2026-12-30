---
date: 2026-12-30
wave: 2
lens: craft
slug: saves-without-notes
brief: product-brief.md
---

# Craft — saves without notes

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths start at `skills/spec/tools/`, tests at `skills/spec/tools/tests/`. Lines are from 2.137.0 (`46d4933a6`).

## Names and places

| New or rewritten | Joins | Exemplar |
|---|---|---|
| The rule that decides what a save still has to do, from facts | `publish/*-rules.ts`. A rule in `publish/` must carry that ending, or the lint zone doesn't protect it | `claims/unsent-rules.ts:17` `standingOf`, one union of answers. In the folder: `publish/branch-rules.ts` |
| What runs Git for it | `publish/save.ts`, rewritten. No new file beside it | `sync/send-claims.ts`: ask, decide, push, with a limit. `core/land-on-ref.ts` for the loop |
| Its lines | `publish/render.ts`, as today | `publish/merge-back-render.ts:23`: a typed result in, lines out |

- Named exports. `function` for logic, arrow constants for one-liners. Unions told apart by `kind`. `Result` is `{ ok, value | reason }`.
- New code returns results. The old save code throws with text for the agent and catches at the door (`publish/save.ts:71`). The rewrite follows the new way.
- Comments are short lines above a declaration that give the reason. No JSDoc.
- Remote Git stays in `publish/`, `sync/` or a host adapter.

## Words in use

- **save** is the running operation and also a queued job. **publish** is documents reaching main and also the lock. **snapshot** is the commit with only documents. **receipt** is what origin took. **hold** has four meanings.
- "saved" is printed for "only here": `saved here, not sent yet` (`plan/record-send.ts:77`), `saved on this computer. Publishing continues.` (`commands/publish-docs.ts:40`), and for "on origin": `saved on origin/<branch>` (`publish/merge-back-render.ts:26`).
- Commits are found again by a trailer on the board (`Spec-Change`, `record/event-rules.ts:23`). Document commits have only their subject. `tests/document-runner.ts:100` relies on the prefix `docs(spec)`.

## Tests

**Must survive.** Documents only on main, conflicts refused, deletions, nothing new sends nothing (`publish.git.test.ts:45,95,142,161,172,181`). A save arrives after a lost or killed push, a failed fetch sends nothing (`save-recovery.ts:63,84,167,191`). Newer main, lost main reply (`publish-commands.git.test.ts:116,148,155`). Named saves (`scoped-publication.ts`). Code and scope guards of a conflict fix (`resolution-cases.ts:92,131,179`). One writer to main at a time (`main-writers.test.ts:84`, `publications.test.ts:56`). Lanes (`publish-merge-back.git.test.ts`).

**Pins the old way, changes or goes.** `publications.test.ts:14,25,45`, `save-send.test.ts:24`, `save-recovery.ts:34,114,186`, `publish.git.test.ts:72,109,119,129`, `snapshot.git.test.ts:127,142`, `main-writers.test.ts:15,39`, `resolution-cases.ts:112`, `finish-never-waits.test.ts:94`, `assigned-claim.test.ts:43`, `close-verdict.test.ts:72,77`, `old-files/old-claims.test.ts:43`.

**Reuse as they are.** `git-repo.ts` (`repoWithOrigin`, `isolatedRunner`), `fake-ref.ts` (lost, late, turned down, a racer), `fake-remote.ts`, `fake-record.ts`, `stub-runner.ts`, `crew-in-hub.ts`, `hub-home.ts`.

**Create.** One runner that numbers every outside call, cuts the n-th (arrived or not, answer lost or process gone), and lets the test commit in the folder before the next run. Today only one-off versions exist (`save-recovery.ts:11,90`, the shim in `finish.git.test.ts`).

**The simulator** (`simulator/two-people*.ts`, `simulator/shared-origin.ts`, `simulator/folders.ts`) is the only place where a new test runs by itself, on every `verify` and in CI with random seeds. It has lost, late and dead pushes. It lacks what a document save needs: ancestry, what a document says, documents on main, and one answer per ref. The whole folder answers within 3 seconds.

**Limits.** `verify` never picks a `*.git.test.ts`. The list of real Git tests is full (69 of 69), so a new file raises the cap with a reason. Extending `publish-commands.git.test.ts` or `save-recovery.ts` needs none.

## Worth extracting

- `retryRaces` (`core/land-on-ref.ts:52`) is the shared loop. `onLatestMain` (`publish/save-send.ts:107`) is a narrow copy and goes.
- `overlay` (`publish/doc-proposal.ts:8`) with `commitOnto` is "this tree with these documents from that commit", deletions included. Private today. The save, the queue and the conflict fix all need it. Test cost: the cases of `snapshot.git.test.ts` move to it.

**Don't extract.** Claims, where who holds it decides. Release, where a moved ref is somebody else's. The push of a lane, where a moved branch needs a merge and the project's checks first. `pushTogether`, which is all or nothing.

## Text for agents that becomes untrue

- `references/send.md:8` (the paragraph on an interrupted save), `SKILL.md:142`, parts of `references/send.md:10`.
- "Preserve the original save" and its kin: `publish/save-scope.ts:47`, `publish/destination-turn.ts:31`, `publish/publish.ts:61`, `publish/save.ts:73`, `publish/named-save.ts:70`, `publish/save-send.ts:41`, `publish/publications.ts:17`.
- `close/points.ts:27`: "sending the documents was not finished".
- `tests/skill-send-wiring.test.ts` pins `send.md`. Mode files are close to their limit of 28,000 characters (`tests/workflow-parity.test.ts:182`): prep 27,635, create 27,321, review 27,803. Text can only get shorter.

## Decisions for the spec to lock

1. How the guard runs by itself: a player in the simulator, a real Git run in CI, or both.
2. What "saved" means in printed lines, now that some say it for "only on this computer".
3. The subject of the commit that carries the documents. Older versions must not take it for theirs.
4. In which order the four callers of `openSave` move, and when the table `publications` goes.
