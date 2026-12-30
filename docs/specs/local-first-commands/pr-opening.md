# PR Opening — Local-First Commands

## Spec state

Ten code phases, one PR and one release each, so every speed-up arrives when it is ready. 7a and 7aa were added on 2026-12-29 and ship together in one last PR after 7. Phases 1, 2, 3, 4a and 5a can start together. 3 and 5a each change a few lines of `plan/revision/preview.ts`, whoever is second merges. 4 edits files of 3, and 5 some of 4a. 6 needs 4a, 5 and 5a on main, because local saves make unsent changes normal and a start would refuse more often. 6a follows 6, and 7 is last.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Only for phase 6, once: in a large project time `list`, `plan show`, a preview and a save. Each has to be under a second. Report the seconds. Anton cut timing every command in every phase and kept this one: "One check on the slow command being fixed is enough." Use a clone whose `origin` is a folder on this computer, because tools from a source checkout push nothing to a real one. Measured on 2026-12-29 in CRM on a copy of the hub: the save takes 0.91 s, but the preview 1.6 s, `plan show` 1.5 s and `list` 1.9 s ([times](research/phase-6/2026-12-29-times-in-crm.md)). `plan show` and `list` are no slower than 2.130.0. The preview was not compared.
