---
kind: gotcha
applies-to: [phase 3+]
created: 2026-12-22T20:09:24-08:00
---

# An equal commit never identifies a PR

A sighting belongs to a document by branch, or by number while that PR isn't merged (`ownsPr` in `plan/pr-sync.ts`). Lanes a shared PR shipped carry its number, so by number alone every read would write its head onto them. An archive never matches. It is called `pr<N>`, or `pr<N>b` and on when a live group has that name. The base counts only for the shared branch: a check on ordinary groups would leave stacked PRs open forever.
