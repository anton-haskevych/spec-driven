---
kind: domain
applies-to: [phase 7]
created: 2026-12-30T04:21:28-08:00
---

# A cloud check reaches the code, GitHub over REST and its own pages, but no website

Seen once on a real machine ([research](../research/2026-12-30-phase-5-look-at-a-cloud-machine.md)).

- Websites are refused by the cloud environment's network settings. A check that needs one says `cloud: false`, unless that environment allows the host.
- `gh api` and `gh run list` work, `gh pr …` doesn't. `gh auth status` fails all the same, so never decide by it.
- Playwright with Chromium is there and opens pages served on the machine. On a refused site it still saves an empty white screenshot, so a screenshot alone is no evidence.
