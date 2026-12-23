---
kind: gotcha
applies-to: [general]
created: 2026-12-22T17:23:04-08:00
---

# An export only tests use may be how a live rule is tested

Knip reports a wrapper that only tests call. Deleting it with its tests can remove the only cover of a rule that still runs. `pickRows` was one: production calls `eligiblePicks` and `firstPicks`, and six tests of how crews choose work went through the wrapper.

Before removing test cases in bulk, read the list of dropped cases. For each live rule in it, call the function production calls. A two-line helper in the test file is enough.
