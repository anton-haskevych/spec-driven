# Phase 4k · Code council, December 12

Three independent read-only Codex reviewers examined the amended preflight and recon beside this note. The domain architect owned maintainability, layers and architecture. The Git engineer owned recovery and transport. The test engineer owned clean code, fixture smells and human decisions.

## Verdicts

| Question | Domain | Git | Test |
|---|---|---|---|
| What hurts? | Report-only verification | Volatile send state | Existing discount example already decided |
| Change | Compare scoped edits exactly | Persist attempts and project every blob | Use a real rounding fork and a clear control |
| Biggest risk | Extra permitted paths | Duplicate after rollback | Losing report binding when removing codes |

## Adopted

| Amendment | Evidence |
|---|---|
| Check complete correction bytes and preserve old scope | review-commit.ts:79–101 returns just the report |
| Match rethink to real questions and keep evidence internal | review-replay.ts:116–157 and codex-review-entry.test.ts:73–83 |
| Keep attempts spent across ref rollback | review-publication.ts:70–105 uses closure state alone |
| Assert actual turns, corrected files and exact readback | shared-review-cases.ts:98–162 currently expects an extra approval |

## Not adopted

No expansion of joined or historical findings-only authority. That needs a matching scoped request.
