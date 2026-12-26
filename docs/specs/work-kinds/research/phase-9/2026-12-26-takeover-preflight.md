# Delayed takeover preflight

## Findings that change the plan

The nine events cover only the delayed push once it is fixed. Exercise the separate retry after a successful push interrupted before the rows change. `tests/simulator/incidents.test.ts:106-151` covers a dead process and a successful takeover, but never retries against a replacement.

## Design against the caller

* The command reads the claim before entry (`commands/take-claim.ts:49,67-71,109`). The remote requires that SHA or absence and refuses another owner (`claims/take-claim.ts:44-52,69-72`). Keep that decision in the existing fake remote (`tests/fake-remote.ts:22-28`).
* The real slot change remembers the original worker, compares the row by value and uses ordinary entry if it ended (`commands/crew/phase-places.ts:54-69`). The memory store serializes rows (`tests/simulator/crews-in-memory.ts:8-20`). Reference equality cannot identify an unchanged worker.
* Keep the simulator responsible for timing and observations. Crew admission stays in the real rules (`crew/rules/entering.ts:26-36,47-49`). The existing cloud guard permits a person's claim, so check the particular owner independently.

## Amendments

1. Observe the lease before either wait in `computer.ts:178-183`. Keep the remote push conditional.
2. Replace the boolean at `fake-hosts.ts:32` with the worker observed for the unfinished swap. Use one guarded path for both attempts. Keep ordinary admission when the prior worker ended. Cover a replacement on retry without lowering the checks at `checks.ts:33,36`.
3. Keep `computer.ts` (248 lines), `fake-hosts.ts` (220) and `carrying.test.ts` (87) under 250 lines. Reuse the claim push machinery where possible.

## Defaults applied

Use in-memory events and the existing scheduler. Retain 300 cases, the 30-second limit and both cloud safety checks.

## Forks for you

None.
