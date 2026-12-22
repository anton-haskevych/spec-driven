---
kind: decision
applies-to: [general, load-bearing]
created: 2026-12-21T19:22:45-08:00
---

# Only a closed crew launch leaves a release fact

Ordinary sessions hold reservations too (`crew/independent.ts:126`). Writing the fact for every removal would refuse a person who releases a phase and takes it again, for good, because the file is never deleted. Every removal states a cause, and only `released` writes the fact.

The format is permanent from the first release. Phases 4 and 5 read fields that phase 1 writes.
