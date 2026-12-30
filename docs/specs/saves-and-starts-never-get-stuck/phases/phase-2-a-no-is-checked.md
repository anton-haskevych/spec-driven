---
work: code
code: true
---

# Phase 2 — A "no" is checked against GitHub

**Goal:** One place decides what became of a push, and it looks at origin before it believes a "no".

**Outcome:** When two sessions save in the same second, the slower one goes again by itself instead of reporting a refusal. Costs one short look at GitHub per "no". Medium risk: phase claims go through the same place.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `core/remote-push.ts`
- `core/remote-git.ts` (`listRefs` gets a destination)
- its callers: `core/land-on-main.ts`, `record/ref.ts`, `publish/{push,push-commit,merge-back}.ts`, `sync/saved-edits.ts`, `crew/land-cloud.ts`
- `tests/{remote-push,remote-push-declined}.test.ts`, `tests/fake-ref.ts`

## Implementation guidance

[Technical §4](../technical.md#4-judging-a-push-coreremote-pushts) has the table, who uses it and who doesn't. `reply` and `pushOutcome` read an answer and stay pure, they have no Git to look with. The new function pushes and looks, and a pure rule beside it decides. Write that rule and its table test first. A caller that already looks again after a lost race (`landOnRef`, `sendGroup`) then does the right thing on its own.

Three rows are easy to get wrong. A failed hook or a protected branch is a real no, also when main moved meanwhile. No answer and an unchanged origin is **unknown**, not a no: `sync/send-claims.ts` takes a no for "nothing is on its way" and drops its two-minute wait. And our commit can have arrived with somebody's on top, so compare by ancestry, not by equality.

Feed the tests GitHub's own words, from real pushes: `[remote rejected] (cannot lock ref 'refs/heads/x': is at <sha> but expected <sha>)` with `remote: GitHub found 358 vulnerabilities …` in stderr. The second line is why agents were shown a security notice as the reason. `remote:` lines are the reason only when a hook declined the push.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Seen live while this spec was prepared: `card add` answered `refused, nothing written. cannot lock ref 'refs/spec-board/record'`, because another session saved to the board in the same second.
- `publish/atomic-push.ts` judges its two refs together and has its own rule for a stale lease. Leave it.
