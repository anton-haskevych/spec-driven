# Phase 2f private save council · 2026-12-12

Scope covers the private save, receipt lifetime, retry after queue retirement and original authority.
- durability reviewed crash consistency, authority and failure smells.
- layers reviewed dependency direction, clean architecture and maintenance.
- git_proof reviewed isolation, clean code and observable Git behavior.

Three independent read-only Codex reviewers launched together. Inputs were the adjacent private-save recon and preflight and assigned source paths. No implementation delegated.

## Verdicts

| Question | durability | layers | git_proof |
|---|---|---|---|
| Verdict | Approve with changes | Approve with amendments | Approve with test amendments |
| What hurts | Missing guarded refresh | Two intent encoders | Prior synthetic receipts contaminate the case |
| Change | Monitor proof around push | Separate tick and note receipts | Inspect queue before forwarding |
| What bites | Proof loss during retirement | Ordered trailer digest | False recovery from memory |

## Adopted

| Change | Reason and evidence under skills/spec/tools |
|---|---|
| Pass both guarded readers, check entry, unchanged binding and handoff absence again at reservation | native-update.ts:72–81 guards only read. commands/managed-board.ts:77 refreshes separately. cycle-readers.ts:187–198 supplies both |
| Use one progressIntent and the current hostname | record/replay.ts:55–57 hashes ordered bytes while runtime/codex/entry-success.ts:28–31 sorts keys |
| Decode the attempted handoff, create exclusive proof and verify exact bytes before and after push | plan/docs/phase-doc.ts:137–152 normalizes the actor. claims/atomic-file.ts:10–21 refuses collisions. record/replay.ts:22–39 retains the queue on lost authority after acceptance |
| Treat the single pinned tick only as permission to inspect its base in tick-recovery.ts:168–176 | Ordinary recovery still requires an empty queue. A tick is never the note proof |
| Run first in checkSavedNote via the existing exact test name, with tracked settings on local main and live claim evidence | tests/phase-note-recovery-git.ts:191–208 leaves a corrupt queue. tests/context-stored-runtime.git.test.ts:56 passes through the helper result |
| Capture queued and retained bytes before the real board push, assert outside caught dispatch, reconstruct twice from disk, remove proof and refuse | record/ref.ts:34–39 moves tracking state separately. Check bare origin and count actual sends. Real Git only, no host commands |

## Not adopted, and why

No reviewer requested expansion. The tentative new test filter in recon would collect zero cases. Use bun test ./skills/spec/tools/tests/context-stored-runtime.git.test.ts -t '^recovers the original save twice after an approved tick$'. No forks. No public or feature publication wiring.
