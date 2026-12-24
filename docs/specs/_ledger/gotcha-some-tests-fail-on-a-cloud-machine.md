---
kind: gotcha
paths: [skills/spec/tools/tests/**]
seen-in: [cloud-workers]
created: 2026-12-24T08:12:00+00:00
---

# Four test files fail in a Claude cloud session, on every branch

The machine runs as root, so a file without permissions can be read and written, and its Git rewrites addresses for a proxy. On 2026-12-24
these failed there on the shared branch as well: one case each in `hub-open.test.ts` and `old-files/claims-and-changes.test.ts` (permissions),
`crew-tick.git.test.ts` ("cannot verify origin without URL rewrites") and `board-command.git.test.ts`. Compare with the shared branch before
you look for your own mistake.
