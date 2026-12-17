---
date: 2026-12-16
wave: 1
lens: implementation
slug: crew-startup
brief: product-brief.md
---

# Phase 1 · Why the competition directory overseer stopped

Incident on 2026-12-16, standard Codex Desktop request `oversee-crew competition-directory-enrichment` in CRM main. Version 2.93.4, source `6b6c07ac`. Paths below start at `skills/spec/tools/`. The two installed packages and the checkout matched on the participant reader, admission, capacity accounting, worker authority and launch handler. No live host or worker was started for this investigation.

## Verified

- The first request selects the overseer lookup. Before dispatch, the native host refreshes its list of owned workers across the checkout and indexed repositories. It calls the full participant reader just to return owned Codex handles. See `runtime/codex/ordinary-crew.ts:42–44,83–86,109–114,132–150` and `runtime/codex/native-crew.ts:109–130`.
- The installed reader threw `unverified crew state` at `crew/machine-participants.ts:22`, called from line 48. It permits only the `briefs/` subdirectory. An isolated copy of 22 run files and the claim documents parsed. Adding either historical `pages/` or `reviews/` alone reproduced the error. Adding the old boot note alone made the read return no result at lines 49–51. This happens before the competition plan is read. No directory run or reservation file existed.
- A second problem occurs later. Start can create the branch and run before the first worker requests a slot. Both hosts enter `commands/crew/launch-session.ts:44–94`. The slot check precedes tree placement and sending the assignment. See `commands/crew/overseer.ts:25–57` and `crew/background-admission.ts:48–78`.
- CRM held 38 distinct execute entries across those run files, none for the requested spec. There was no machine membership file. A fresh registration includes the calling host only. A foreign claim or an unmatched launch attributed to Claude prevents registration. Recognizing both hosts still leaves unmatched launches at the capacity check. See `crew/background-enrollment.ts:11–26`, `crew/machine-index.ts:89–140`, `crew/machine-participants.ts:62–83` and `crew/machine-accounting.ts:56–94`.

## Reuse

`crew/deps.ts:60–88` already recognizes run files by name. `crew/reservations-document.ts:33–79` validates worker identities, targets and slots. Restrict each read to the records it consumes. Preserve checks for unsafe paths and corrupted operational records. A named list of historical document exceptions would fail on the next unfamiliar folder.

## Neighbors

The planning workflow's file overlap query found completed `oversee-one-spec` and `owner-split` work. Related work includes [Codex runtime support](../../codex-runtime-support/CLAUDE.md) for the shared admission contract and installed acceptance, and [Overseers never stall](../../overseers-never-stall/product-brief.md) for fairness and wakeups. Phase 1 owns this startup regression. It preserves the shared limit and leaves fairness and the broader host rollout separate.

## Still open

Which reads can be removed without displacing a live owner, losing an uncertain send or admitting a seventh worker? [Wave 2](2026-12-16-wave-2-ownership-and-slots.md) separates those questions.
