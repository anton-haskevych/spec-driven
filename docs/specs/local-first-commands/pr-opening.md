# PR Opening — Local-First Commands

## Spec state

Ten code phases, one PR and one release each, so every speed-up arrives when it is ready. Phases 1, 2, 3, 4a and 5a can start together. 3 and 5a each change a few lines of `plan/revision/preview.ts`, whoever is second merges. 4 edits files of 3, and 5 some of 4a. 6 needs 4a, 5 and 5a on main, because local saves make unsent changes normal and a start would refuse more often. 6a follows 6, and 7 is last.

## Pre-PR checks

- [ ] gate: pre-pr
