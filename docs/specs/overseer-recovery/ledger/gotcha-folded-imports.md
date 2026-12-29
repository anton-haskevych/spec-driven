---
kind: gotcha
applies-to: [phase 11]
created: 2026-12-29T06:46:00+00:00
---

# Check private imports on each resolved edge

Written module strings preserve erased types but miss a path built from two literals.
Include Bun's folded imports on each helper. A transitive ban on private files would
also reject a public entry loading its own implementation.
