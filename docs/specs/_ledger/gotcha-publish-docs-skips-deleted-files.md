---
kind: gotcha
paths: [skills/spec/tools/publish/**]
created: 2026-10-07T19:16:23-07:00
seen-in: [active-work-view]
---

# Publishing the documents deletes a file on main too, but not in versions up to 2.102

A spec document that a branch deleted goes from main with the next `publish-docs`, `merge-back --push` or `resolve-docs`. When main edited the file meanwhile, that is a conflict like any other: resolve it in the tree `resolve-docs` names, by deleting the file there or by keeping it.

Until 2.102 only added and changed files were published. A deletion was reported as "not published (deleted on the branch)" and stayed on main, so a flow that removes a file to change shared state didn't land. Computers with an older version still do that.

Compare with `--no-renames` in this code. With rename detection a moved file shows only its new path, and the old one stays on main.
