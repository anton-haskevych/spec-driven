---
date: 2026-12-31
wave: 3
lens: implementation
slug: which-layer-is-sick
brief: product-brief.md
---

# Recon — which layer is sick

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Anton asked to check the symptoms and the responsible layer before any solution. Measured by the lead on the CRM board, 2.140.1, load about 4, medians of 3 to 25 runs.

## Verified: what each layer costs

| Step | Time |
|---|---|
| Ask the hub for one document, or for the newest event | 0.008 ms |
| Ask the hub which specs changed in the last hour | 2.2 ms |
| Read the whole board into memory (7,069 documents, 8.5 MB) | 9.6 ms |
| Work out the state of all 156 specs | 41 ms |
| Find what may be released | 23 ms |
| Start one Git that does next to nothing | 13 ms |
| Start the tool (`spec.ts`) | 90 ms |
| Ask GitHub whether the board moved (`ls-remote`) | 857 ms, waiting |
| One settle with nothing to do (wave 1) | 2,280 ms, 141 Git processes |

- 415 commits on the board's ref in 24 hours, 3.5 documents each in a sample of about 25.
- 8 plugin processes held 739 MB at one moment. One process that read the whole board held 127 MB.
- 118 of 1,138 production files ask Git something (`git.run` or `git.out`).
- 24 files call a function that works out whether a phase merged, shipped or is live. Most share the same functions. They repeat the work, not the rule.
- None of the hub's 40 tables holds that conclusion. `release_checks` holds evidence for it.

## What follows
- The calculation is small: about 75 ms for everything, a fraction of a millisecond for one spec. The time goes to starting Git again for facts that were known.
- The hub is already the one store on the computer. It keeps what was said (documents, PRs, events), and not what follows from it. So every reader works it out again, and settle does it on a clock.
- Git is good at carrying changes between computers. Here it is also asked as a database, once per question.
- Another remote would not remove this. The remote is asked once per round.
- Ports exist (`Runner`, `Git`, `RecordPort`, the import rules in AGENTS.md). What is missing is one owner for the conclusion inside them.
