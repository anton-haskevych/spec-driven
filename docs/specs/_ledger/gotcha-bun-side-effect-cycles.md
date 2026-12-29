---
kind: gotcha
paths: [bunfig.toml, skills/spec/tools/tests/module-boundaries.test.ts]
created: 2026-12-29T03:55:00+00:00
seen-in: [overseer-recovery]
---

# Check side-effect imports in the runtime graph too

Bun 1.5.0 import/no-cycle caught three modules importing each other's functions.
With only bare side-effect imports on all three edges the same configuration passed.
Keep the runtime traversal alongside the native rule. An erased type edge stays legal.
