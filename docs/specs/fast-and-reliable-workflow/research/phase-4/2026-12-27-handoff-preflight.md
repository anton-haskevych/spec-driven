# Handoff preflight

## Findings that change the plan
publish/save-scope.ts:33–45 hashes the working folder and symbolic branch. A detached worker cannot rely on that folder. publish/publications.ts:32–48 also allows a foreign request to reconcile. The original request needs credit even then. commands/launch.ts:52 permits no-target starts without placement. launch/open-terminal.ts:16 cannot prove an uncertain start by terminal status.

## Architecture and ownership
Keep immutable requests separate from branch progress. The hub stores data and enforces transactions. Publication owns pins, order and receipts. Commands connect detached delivery with launch. Only launch and crew interpret host evidence. The board sender remains independent. Preserve existing branch behavior and rules in tests/runtime-boundaries.test.ts:12–22.

## Amendments
1. Check clone and destination independently of the live checkout on detached delivery. Pin the proposal before recording an attempt and credit the request in the receipt transaction.
2. Add an independent closing revision and request obligations. Recheck before taking a release lease and compare before deletion. Defer cleanup.
3. Bind explicit starts to the saved version and calling host, persist identity before issue and reconcile uncertainties. Recheck placed content, including companions. Cover the lost answer separately from offline close.
4. Preserve the old progress table. Raise the writer floor when accepting work incompatible with old writers.

## Defaults applied
Use Git refs for pins and the existing hub for requests and starts. Keep ambiguous terminal starts pending.

## Forks for you
None.
