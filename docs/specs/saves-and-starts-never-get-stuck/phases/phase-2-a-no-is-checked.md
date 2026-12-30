---
work: code
code: true
---

# Phase 2 — A "no" is checked against GitHub

**Goal:** One place decides what became of a push, and it looks at origin before it believes a "no".

**Outcome:** When two sessions save in the same second, the slower one goes again by itself instead of reporting a refusal. Costs one short look at GitHub per "no". Low risk.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `core/remote-push.ts`
- `publish/push-commit.ts`, `record/ref.ts`, `claims/remote.ts` where they call it
- `tests/{remote-push,remote-push-declined}.test.ts`, `tests/fake-ref.ts`

## Implementation guidance

[Technical §4](../technical.md#4-judging-a-push-coreremote-pushts) has the four answers. `reply` reads one answer and stays pure. The look at origin goes behind `leasePush` and `pushOutcome`, so that claims, the board, lanes and the background push get it without knowing. A caller that already looks again after a lost race (`landOnRef`, `sendGroup`) then does the right thing on its own.

Feed the tests GitHub's own words, from real pushes: `[remote rejected] (cannot lock ref 'refs/heads/x': is at <sha> but expected <sha>)` with `remote: GitHub found 358 vulnerabilities …` in stderr. The second line is why agents were shown a security notice as the reason. `remote:` lines are the reason only when a hook declined the push.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Seen live while this spec was prepared: `card add` answered `refused, nothing written. cannot lock ref 'refs/spec-board/record'`, because another session saved to the board in the same second.
- `publish/atomic-push.ts` judges its two refs together and has its own rule for a stale lease. Leave it.
