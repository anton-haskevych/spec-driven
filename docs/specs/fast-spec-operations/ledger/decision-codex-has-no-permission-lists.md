---
kind: decision
applies-to: [phase 11, 12, load-bearing]
created: 2026-12-23T18:08:58-08:00
---

# Codex gets no list of what may run in which mode

The Codex entry had five such lists. They caused most of its own fixes and still refused about eight things the instructions ask for, like `pr status` for a worker or `phase deployed` for a babysitter. A new command, like `finish`, needed an edit in each of them. Phase 12 deletes them. What an agent does in a mode is said in its mode file, for both apps.

A rule that prevents damage nobody can take back belongs beside the action, where both apps pass: merging in `crew/rules/merging.ts`, taking a phase in `crew/rules/entering.ts`, writing for a closed launch in `crew/ownership-check.ts`.

Dropped on purpose: a plan's author could publish only that plan's documents (`planPaths`), a merge had to match the checkout also for a person's own session, an overseer could not merge at all. Claude never had these, and code still never reaches main with documents.
