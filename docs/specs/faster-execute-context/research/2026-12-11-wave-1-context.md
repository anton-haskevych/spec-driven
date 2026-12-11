# Existing context behavior and reproduction

Checked against published main `6e62167` and the local phase 4 code at `1b779b2`. Paths below start at `skills/spec/`. Line references use main unless noted.

## Verified

- `tools/context/references.ts:10–19` reads the guide, ledger index, code map and both stable documents. `tools/context/packs.ts:144–147` prints only the names and sizes of the stable documents. Reading bytes inside a helper does not deliver their contents to the agent.
- `tools/context/packs.ts:63–84` says the pack covers the phase and guide. Both can be clipped. `tools/context/text.ts:7–11` produces a fallback hint, and `tools/context/in-flight.ts:7–17` already preserves whole notes or lists their locations.
- `tools/context/ledger-scope.ts:28–36` orders live rows by priority. The renderer in `tools/context/packs.ts:112–142` stops at the first row over budget and calls every omitted row general. Reproduce with 100 rows numbered 0 through 99 using the template below and select phase 4.

```text
- `gotcha-0.md` — [phase 4] — required testing for the current phase
```

The phase 4 renderer omitted 15 rows and labeled them general. The regression should assert true classification and a recovery path, independent of the exact count. A local scan of 106 file-backed phases in 13 specs found no real ledger overflow. Two phase entries and two spec guides exceeded their respective size limits.

## Reuse and integration

- `execute.md:18,36` and `resume.md:94–142` overlap. The direct fast path lacks the explicit linked-supplement reminder in resume. Keep one procedure and distinguish permission to load context from permission to implement.
- `execute.md:84–96` already requires a testing estimate. Add the first-test candidate there. Keep reviewer judgment after the estimate.
- Reuse `tools/tests/context-rendering.test.ts:8–40` for typed fixtures, pure rendering and read counts. The heavy-pack test in `tools/tests/context-command.test.ts:141–168` checks size and clipping. Preserve the handoff tests in `tools/tests/context-in-flight.test.ts`.
- The local phase 4 branch adds `tools/context/project-guidance.ts:3–16` and changes `tools/commands/context.ts:102–122`. It lists guidance paths along the spec directory. It does not establish that rules for each source file have been read. Preserve these additions when reconciling the branches.
- Only one of 13 local specs with both stable documents fit both under a combined 12 KiB. Batching outstanding reads works for larger documents without introducing a new allowance or discarding global constraints.
