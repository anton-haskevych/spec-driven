# Phase 2 host integration council, 2026-12-17

Scope covers the two host routes and fresh pickup. Inputs were the host recon and preflight beside this note. Independent read-only council members were the authorization reviewer for layers and architecture, the workflow reviewer for maintainability and clean code, and the acceptance reviewer for test smells.

## Verdicts

| Question | Authorization | Workflow | Acceptance |
|---|---|---|---|
| What hurts | Phase checks missed on recovery | Repeated argument parsing | Exit code can conceal refusal |
| Change | Check original target list | Separate scope from phase hints | Verify both persisted plans |
| Main risk | Incomplete recovery evidence | Lost concurrent correction | Missing original wording |
| First test | Deny valid apply | Verify unchanged refs | Include phase-only denial |

## Adopted

| Change | Evidence |
|---|---|
| Compare original and command scopes before any save, including retry | ordinary-work.ts:51 and plan/revision/save.ts:63 |
| Require reviewed wording for changes to joined tasks | commands/phase/task.ts:21 |
| Exercise actual packaged update, both denials and a fresh read | tests/ordinary-commands.ts:16 |
| Verify file content on recovery | plan/revision/publication.ts:73 |

## Not adopted, and why

No conflicting recommendations. The other host's shared dispatcher can be checked without invoking Claude. No installed Claude session claim follows from it.
