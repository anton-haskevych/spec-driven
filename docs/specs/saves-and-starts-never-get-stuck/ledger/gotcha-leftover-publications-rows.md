---
kind: gotcha
applies-to: [phase 3, 4, 5, 6, 7]
created: 2026-12-30T03:04:08-08:00
---

# Older versions leave rows in `publications` that nobody clears any more

Until 2.137 the next `push` or `publish-docs` picked up a save that was cut and cleared its row. From phase 3 (main) and 5 (branches) on nobody does, and older versions on the same Mac can still add one.

`resolve-docs`, its clean-up of side folders and lanes read that table until phases 6 and 7. Unchanged, they refuse for good, after a save told the agent to run exactly that command. They count only a fix whose side folder exists in this session. On 2026-12-30 this Mac's hub had two such rows, both in CRM.

The same goes for queued saves with `held = 1` and no stored kind: one new try, then told.
