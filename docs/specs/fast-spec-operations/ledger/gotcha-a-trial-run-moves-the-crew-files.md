---
kind: gotcha
applies-to: [general, load-bearing]
created: 2026-12-23T06:29:19-08:00
---

# A trial run of this branch moves the crew files of the clone it runs in

`inCrews` and `withCrews` (`commands/crew/open-crews.ts`) move the old crew files into the hub before anything else, also for `ready`, which only looks. `SPEC_HUB` redirects only the hub. So a trial run in a real folder puts away the run file of a live crew, and its rows land in a throwaway hub. All worktrees of a clone share that `.git/spec-board`.

Try the tools on a copy only: a throwaway clone with a copied `spec-board`, `HOME` and `SPEC_HUB` in throwaway folders, and a local bare repository as `origin`.
