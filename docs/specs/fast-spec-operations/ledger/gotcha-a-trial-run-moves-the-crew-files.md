---
kind: gotcha
applies-to: [general, load-bearing]
created: 2026-12-23T06:29:19-08:00
---

# A trial run of this branch moves the crew files of the clone it runs in

`inCrews` and `withCrews` (`commands/crew/open-crews.ts`) move the old crew files into the hub before anything else, also for `ready`, which only looks. `SPEC_HUB` redirects only the hub. So a trial run in a real folder puts away the run file of a live crew, and its rows land in a throwaway hub. All worktrees of a clone share that `.git/spec-board`.

Try the tools on a copy only: a throwaway clone with a copied `spec-board`, `HOME` and `SPEC_HUB` in throwaway folders, and a local bare repository as `origin`. Take the crews out of the copy and set `worktrees.root` in its `.git/spec-driven/local.md` to a folder of its own. Otherwise a coordinator starts there, keeps running and cuts folders beside the real ones, as it did on December 23. Stub `claude` and `codex`, because a tick stops workers by their real ids. Refresh every Git index first, or each status hashes all files. Run every step in a sandbox that can only write inside the copy. The script is in `research/phase-7/2026-12-23-first-measurement.md`, the sandbox and what else worked in `2026-12-23-second-measurement.md` and `2026-12-23-third-measurement.md` beside it.
