---
kind: gotcha
paths: [skills/spec/tools/tests/fixtures/runtime-*/**]
created: 2026-11-28T21:22:48-08:00
seen-in: [safe-to-close]
---

# Moving a module a frozen fixture imports: change only `relocated` in its manifest

When a module that `tests/fixtures/runtime-2.51.0/` imports moves, repoint the fixture's import and the matching `"relocated"` entry in its `manifest.json`; leave `"original"` and `sha256` alone. The provenance test (`runtime-legacy-readers.git.test.ts`) swaps each `relocated` specifier back to `original` before hashing, so the hash still proves the 2.51.0 text is untouched. Editing `original`, or the fixture's code, breaks the hash.

Seen moving `parseJson` from `pr/gh-records` to `core/json` (safe-to-close phase 7): two fixture files and two manifest entries, hash unchanged.
