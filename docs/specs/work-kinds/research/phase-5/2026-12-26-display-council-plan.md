# Phase 5 persona council on the plan (2026-12-26)

Scope covers display parity, truthful release labels and recovery of named follow-ups.
The architecture reviewer traced layers and maintainability. The recovery engineer checked failure modes and test coverage. The UI specialist checked user language and duplication.
Inputs were the adjacent recon and preflight, design, phase and checkout. All three were read-only.

## Verdicts

| Question | Architecture | Recovery | UI |
|---|---|---|---|
| Ownership | Pure plan projection | Keep proof separate | Separate kinds and labels |
| Missing path | Standalone release and file asks | Claims after closure | Filters and bars |
| First regression | Fresh closed plan | Merged without release | Compare merged, live and done |

## Adopted

| Change | Reason |
|---|---|
| Start with merged PR A and remove deployment in the page fixture. Compare live and done. | Recovery and UI found the existing live square would pass at tests/page-model.test.ts:33. |
| Share stages and work counts. Pass PR evidence and existing release observations from each source. | Architecture traced board/load.ts:180 and context/release-lines.ts:14. Keep file ticks independent of deployment and respect new open tasks. |
| Partition display after ranking, retain claims, parks, explicit waits and owner filters, show standalone merged waits. | board/flight-targets.ts:30 hides finished claims. board/deploy-waits.ts:15 requires a consumer. |
| Exercise fresh closure through named selection and tick, then reread the same record. | Recovery found stale ids after a tick in plan/ops/tick.ts:81. Cover unticked file asks and manual terminal states separately. |
| Share card work inference and filter both tag sources. Count a mixed card once with code first and leave unknown work unclassified. | UI verified page/render-now.ts:59 and page/plan-rows.ts:17. Preserve questions, groups, warnings and card evidence. |

## Not adopted, and why

- Starting with the closure test would mix placement into the stage change. It belongs to task 5.3. Existing tick tests guard refusal and proof, so use an evidence-bearing completion here and retain those tests.
- An ask is not a versioned question. Keep the existing answer form limited to page/render-now.ts:45.
- The plan controls display only. Keep crew candidates and release publication untouched.
