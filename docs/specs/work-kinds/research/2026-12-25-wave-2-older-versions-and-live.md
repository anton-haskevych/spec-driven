---
date: 2026-12-25
wave: 2
lens: implementation
slug: older-versions-and-live
brief: product-brief.md
---

# Recon Wave 2 — older plugin versions, and what "live" can rest on

*Source of record — do not edit. Distilled into the spec by `/spec create`.*
Paths under `skills/spec/tools/`. One explorer, from reading code; no older version was run.

## Verified: a new fact on the shared record
- CRM's board is at layout 7, so only 2.102.0 and later touch it (`record/layout.ts:5`, `record/write.ts:51`).
- **Phase or spec field:** ignored by older versions on read, kept by their patch updates. Missing on phases they create.
- **Card field:** the card is rejected and vanishes for them (`cards/card-doc.ts`), and `cards/spec-card.ts:38` can create a duplicate.
- **Card tag:** a plain string, works everywhere since 2.56.0.
- **Field on a card's source or on a tag:** ignored on read. A queued change with an unknown key is refused.
- **New document in a new folder:** ignored, no bump needed (precedent: `sessions/`, 2.57.0). Under `cards/`, `card check` reports it.
- **Per-spec layout guard** (`plan/docs/release-checks.ts:12`): older versions still show the spec but refuse plan writes. Never goes back down.
- **Board-wide layout bump:** locks every older session in every project out. The most disruptive.
- `cards/load.ts:82` replaces whole documents, so it drops extras.

## Verified: "live"
- `deployed` is set by hand (`update.md:62`) or by babysit when settings have `deploy: { paths, gate }`. Neither CRM nor this repo has that section.
- CRM, finished code phases: 1,182; 341 marked deployed, 306 with a recorded merge, 595 with neither. Since 2026-12-11: 363 finished, 80 marked deployed. This repo: 0 of 146.
- So a missing `deployed` means "nobody wrote it down", not "not live".
- 65 unfinished CRM phases wait for a deploy; for 19 the work is ticked and only the mark is missing.
- The plugin reads no deploy signal. CRM's backend workflow writes GitHub deployments (`deploy-backend.yml:124`), and its other deploy workflows run on push to main.

## Reuse
The additive folder, card tags, the per-spec layout guard, `deployed`, `merges`, the `deploy:` settings section.

## Still open (decisions for create, not unknowns)
- Which carrier a card's kind uses.
- What proves "live" where a project has a deploy signal, and what is shown where it has none.
