# Phase 6b · Code council on review and continuation

Scope covers the normal Codex request from independent review through fresh pickup. Inputs are the adjacent recon and preflight notes, the phase and the sources at f70d87a3. Three independent read-only reviewers returned.

- Git recovery reviewer covered lost receipts and architecture.
- Domain reviewer covered ownership, layers, maintainability and duplication.
- Acceptance reviewer covered test value, clean code and what a new reader actually sees.

## Verdicts

| Question | Git recovery | Domain | Acceptance |
|---|---|---|---|
| What hurts? | Offline can follow a successful write | ID and phase selectors diverge | The same directory can hide missing publication |
| Change | Retain the local claim until reconciliation | Carry the reviewed task condition through replay | Distinguish unpublished and shared notes |
| Main risk | Assuming the original take was local | An ID survives a task move | Ticking the only task proves no next selection |

## Adopted

| Change | Reason |
|---|---|
| Check local work in the relevant checkout and show its location separately | A local draft and published status serve different purposes |
| Keep no-origin release and refuse uncertain remote removal | A lost result is not proof of absence |
| Use the reviewed phase and wording at edit and replay, allow an identical retry | Protect an intervening change without rejecting unrelated edits |
| Resolve the question target and check the bound worker | Equivalent writes should have equivalent scope |
| Check the received note and remaining task using another identity and checkout | An author reading its own files does not prove delivery |

## Not adopted

- Treating a failed remote take as proof of local-only ownership. The remote push can succeed before a lost reply. Keep the truly local case when there is no remote.
- Live Claude Code checks are deferred by Anton. No new certification framework or production board migration.
