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
- Phase 4 replaces `board` in `dispatch.ts`. Then `refreshFirst` in `lint/exceptions.json` goes or changes with it.
- Phase 7 still has to list who gets a full `systemRunner`, and to move `defaultBranch` out of `core/run.ts`: it can ask `gh`.
