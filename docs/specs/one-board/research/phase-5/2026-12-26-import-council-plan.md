# Phase 5 council on imports

Scope covers import identity and recovery across two Git writes.
The architect reviewed layers, maintainability and the full caller path.
The migration engineer reviewed data preservation and clean code.
The test engineer reviewed fixture quality, failure cases and code smells.
Inputs were the adjacent recon and preflight, phase 5 and technical.md.

## Verdicts

| Question | Architecture | Migration | Tests |
| --- | --- | --- | --- |
| Ownership | Shared policy | Distinguish identity from proof | Verify both lists |
| Landing | Separate spec holds | Reserve occupied trees | Race main only |
| Recovery | Preserve record subject | Separate counts and pending work | Test lost responses |

## Adopted

| Change | Evidence |
| --- | --- |
| Index origins once, bind accepted pairs to raw blobs and compare creation history locally. Retain uncertain and metadata-only changes on both lists. | cards/read.ts:16-36 and cards/backlog-card.ts:49 can drop malformed or changed work. record/git-history.ts:25 may fetch. |
| Preserve existing subjects and report imports separately from archive failures. Retry outstanding files even without banner eligibility. | record/event-rules.ts:37, plan/board-upkeep.ts:63-87 and plan/upkeep-main.ts:27 |
| Check nested paths, staged tree, working bytes, CRLF, occupied files and directories. | record/ref.ts:103 scopes the record to cwd. tests/git-repo.ts:68 trims text. |
| Keep resolved files and invalid schedules intact, report safely. Keep source text out of JSON. | doctor/backlog-item.ts:16-18, backlog/items.ts:47 and commands/list.ts:123 |

## Not adopted

Rewriting the title in an archive would change original bytes. Keep the original and share the narrow
title recovery with the doctor. Keep history reads at the edges and pass facts into pure decisions.
