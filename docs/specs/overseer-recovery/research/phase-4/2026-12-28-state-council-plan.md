# Phase 4 persona council on the plan (2026-12-28)

Scope covers the board, its local history, crew evidence and protected transport. Inputs are the adjacent recon and preflight, phases 3 and 4 and the production callers. Opinions only.

## Verdicts

| Reviewer | Responsibility | Verdict |
| --- | --- | --- |
| Architecture | Whole workflow, maintainability and layers | Amend final proof and lane observation |
| Git | Destination, recovery and transport complexity | Amend identity ownership and test a warm hub in a cold clone |
| Persistence | Clean code, fixtures and compatibility | Amend branch clock and ancestry handling |

## Adopted

- Architecture found that crew/rules/cloud-report.ts:124 can downgrade done to working on the published view. Require positive completion before delivery, including a task the report omitted. Preserve unfinished handover. Pass the same plan to lane layout, fallback and recording. Move status and closing measurements off clone tracking.
- Git found that record/read.ts:45 stamps before reuse. Keep local object verification on writes, separate a confirmed read hit and exercise warm and cold paths with a peer advance. Keep the scratch index and existing leases. Exercise the existing joined caller and destination changes at the Git boundary. The phase 3 guidance at line 28 explicitly owns publication.ts and original preview destination, scoped file bases, paths and receipts. Preserve that boundary in C.
- Persistence found that hub/schema.ts:111 cannot store first absence. Add a leased per-branch observation with nullable tip beside positive history. Cover absence, disappearance, unrelated rounds, older writers and failed board transfer. Ensure a cold clone cannot call missing ancestry a replacement (record/confirmed.ts:53–70). Retain the last view on unknown evidence.

## Not adopted, and why

- Testing absence alone misses transfer races. Keep the cheap absence case alongside direct transfer and real caller checks.
- Do not introduce another revision identity or modify the parallel revision adapter. Test the transport independently against this checkout and leave replay validation to B.
