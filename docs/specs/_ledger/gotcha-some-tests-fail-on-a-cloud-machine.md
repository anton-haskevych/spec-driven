---
kind: gotcha
paths: [skills/spec/tools/tests/**]
seen-in: [cloud-workers]
created: 2026-12-24T08:12:00+00:00
---

# Two test files fail in a Claude cloud session, on every branch

The machine runs as root, so a file without permissions can be read and written. On 2026-12-24 one case each in `hub-open.test.ts` and
`old-files/claims-and-changes.test.ts` failed there on the shared branch as well. Compare with the shared branch before you look for your
own mistake.

Its Git also rewrites SSH addresses of GitHub for a proxy, its clones have no `origin/HEAD`, and `gh` answers REST calls only (`gh api
repos/{owner}/{repo}/…`), since GraphQL is refused with a 403. Code that has to work there may rely on none of these.
