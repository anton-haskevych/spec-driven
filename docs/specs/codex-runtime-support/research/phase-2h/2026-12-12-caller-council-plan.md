# Phase 2h caller council, December 12

Three independent read-only Codex seats judged the caller recon and preflight against the original source and recovered tip. Scope covers command approval, one atomic send and retained history.
- layers, domain architect for maintainability, layer placement and clean architecture.
- receipts, distributed storage engineer for identity, durability and races.
- isolation, test engineer for behavioral evidence, smells and clean code.

## Verdicts

|Question|layers|receipts|isolation|
|---|---|---|---|
|What hurts|Repeatedly checking a retired receipt|Reporting a descendant as the attempted commit|Catalog stripping may discover live hosts|
|What changes|One lease owner, preserve proposal time|Verify original parent and accepted SHA|Record every runner and isolate each repo|
|What bites|Cleanup needs the same evidence|Rewritten history with copied metadata|Registration end is a second write|

## Adopted

- Keep one lease for creation. For other decisions use sessionBinding, refresh and verify the active writer. Keep proposal time for stamps (plan-apply.ts:155, paired-plan.ts:144).
- Check the previewed raw receipt at authorization. Let outbox.ts:161–183 control its replacement. Record push identity and distinguish the proven attempt from the current tip. Extend the original parent check in field-conflict.ts:79–92. Retain the 2f single-attempt rule.
- Preserve complete catalog, sessions and project evidence through selection and paired-session.ts:212–233. Reject partial injection before discovery. Assert no unexpected commands and separate writes for the edit and any registration end. Test failed cleanup, stale approvals, changed receipt, lost replies and a competing descendant.

## Not adopted, and why

No contrary recommendations. Registration release follows only the original standalone evidence in board-end.ts:105–127. Existing user authority and publication limits remain unchanged.
