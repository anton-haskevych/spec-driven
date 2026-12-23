---
kind: gotcha
applies-to: [general]
created: 2026-12-22T17:23:04-08:00
---

# An export only tests use may be how a live rule is tested

Knip reports a wrapper that only tests call. Deleting it with its tests can remove the only cover of a rule that still runs. `pickRows` was one: production calls `eligiblePicks` and `firstPicks`, and six tests of how crews choose work went through the wrapper.

Before removing test cases in bulk, read the list of dropped cases. For each live rule in it, call the function production calls. A two-line helper in the test file is enough.

The pruning script of phase 1 (`research/phase-1/tools/`) also drops a test that only names a deleted file in a list. In phase 5 it took out the import table's check, the startup checks and the packaged entry. Restore those files with Git and take out the name by hand.

Reading alone is not enough after a big deletion. In phase 5 all unit tests were green, and a fresh reader who broke one rule
at a time still found 11 live rules nothing watched any more: a claim given back on origin, an open approval, the ship mode in
a brief. Break each rule at the old commit and at the new one. What only the old tests catch has lost its test.
