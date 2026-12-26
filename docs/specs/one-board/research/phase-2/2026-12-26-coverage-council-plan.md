# Phase 2 persona council on coverage (2026-12-26)

Scope covers the domain rule, delayed delivery and what the reader learns.
The architecture reviewer traced both homes and dependencies. The delivery reviewer
checked recovery and compatibility. The domain reviewer checked prep, language and
code smells. Inputs were the adjacent trace and preflight, the design and technical brief.

## Verdicts

| Decision | Architecture | Delivery | Domain |
| --- | --- | --- | --- |
| Keep a pure query and separate creation | Yes | Yes | Yes |
| Plan after ordinary validation | Inject a delivery step | Add pairs outside the cap | Keep grouping generic |
| Main and record race | Recheck both | Retry unchanged | Honor joined fields |

## Adopted

| Change | Evidence |
| --- | --- |
| Compare effective statuses and distinct targets, refuse invalid pairs explicitly | Domain, cards/spec-card.ts:38–50 and plan/upgrade.ts:105 |
| Include seeded and resumed prep, check prior imports and reuse open links | Domain and delivery, prep.md:33,305–310 and cards/backlog-card.ts:27 |
| Check generated origin, sole coverage, effective status and retain done warnings | Domain, board/card-rows.ts:11 and page/needs.ts:92 |
| Use delivery-only expansion on the sending view, hold same-card dependencies including sources, preserve normal limits | Architecture and delivery, record/next-group.ts:49–81 and cards/plans.ts:114–125 |
| Hand over even if other cards currently cover the work, retry missing publication without pinning to board tip | Delivery, record/changes-here.ts:67 and record/unsent.ts:59 |
| Preserve confirmed mappings across lost responses and reloads | Architecture and delivery, record/confirmed.ts:64–68 |
| Recheck published status on unchanged retries and guard the main/record race | All, commands/spec-status.ts:18 and sync/send.ts:73 |

## Not adopted, and why

Keep the requested missingSpecCards name for the query. Avoid saving a speculative seed for
unpublished prep. The spec requires published evidence and a retry when only main changes.
