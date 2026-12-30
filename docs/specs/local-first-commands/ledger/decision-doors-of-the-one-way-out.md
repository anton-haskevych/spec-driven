---
kind: decision
applies-to: [phase 3+]
created: 2026-12-29T20:24:29-08:00
---

# The check through helpers stops at the doors

`tests/one-way-out.test.ts` follows each file in `commands/` through its imports to a file that goes out. It stops at the modules that
read or save in the hub (`DOORS`). They load remote code for whoever asks origin on purpose. The lint rule catches those calls by
name: `readPlansNow`, `originPlans`, `publishedPlansNow`, `.fetchTip()` and `from: "origin"`.

- A new module that commands read or save with becomes a door only when its waiting variant has a name the rule knows.
- A new function that waits and stands in a door needs its name in `lint/one-way-out.ts`.
- A constant or a local helper in a module that pushes marks every importer. Move it out, as `OLDER_PLUGIN` and `readHolder` were.
- Since phase 4 `waitFirst` in `lint/exceptions.json` names the commands and actions that need `fresh`.
- `defaultBranch` (`sync/default-branch.ts`) can ask `gh`. Whoever reads or saves takes `knownDefaultBranch` (`mainline/default-branch.ts`).
