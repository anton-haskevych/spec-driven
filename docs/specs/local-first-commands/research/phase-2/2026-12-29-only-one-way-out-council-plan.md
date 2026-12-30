# Phase 2: persona council on the plan (2026-12-29)

Scope: a new lint rule, a list that only shrinks, an import check and two types at the boundary between commands and the outside. The risk is a check that people learn to go around, or that misses what it was built for.

Council: Mark Seemann (ports and layers, coherence of the whole use case), Nicholas Zakas (what a custom rule misses and wrongly flags), Neal Ford (ratchets and tests), the coding agent who adds a command next week (messages, names, merge conflicts). Standing questions: layers and clean architecture Seemann, code smells Zakas, long-term maintainability Ford, clean code the agent.

Inputs: the recon and preflight notes beside this file. Opinions only. All claims about the code below were checked.

## Verdicts

| Question | Seemann | Zakas | Ford | Next agent |
|---|---|---|---|---|
| Two types, one rule, one list | keep | keep | keep | keep |
| The import check (preflight C) | misses who waits | misses who waits | misses `landOnMain` | misses a copy of `owner` |
| Message names `RemoteGit` first | — | wrong advice | wrong advice | wrong advice |
| `inlineConfig = false`, no comparison with `main` | keep | keep | keep | keep |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| **C is replaced.** For each file in `commands/`, follow all runtime imports to a file that goes out and stop at the doors: the modules that read or save in the hub. Commands that still get out are listed by name. A name that no longer gets out has to go. The failure prints the path. | The agent and Ford: `commands/owner.ts` → `core/land-spec-field.ts` → `core/land-on-main.ts:51` pushes, and no check saw it. Names, because a count hides a swap (agent). |
| **Doors:** `core/run.ts`, `sync/write-ports.ts`, `sync/shared.ts`, `plan/read-plans.ts`, `plan/phase-writer.ts`, `record/read.ts`, `board/load.ts`, `sessions/facts.ts`, `crew/cloud-sight.ts`. | Without them 129 of 154 command files are marked, also those that only read the hub. A function-level call graph marked 112 and took 2.2 s. With the doors it is about 95. |
| **A fourth kind in the rule, `waits`:** `readPlansNow`, `originPlans`, `publishedPlansNow`, `.fetchTip()` and `from: "origin"`. | Zakas and Seemann: the doors have a live variant beside the local one (`plan/read-plans.ts:150-156`, `core/git-seams.ts:7`). This closes the doors. |
| **The commands that refresh first are listed by name** (rows with `board` in `dispatch.ts`). | Seemann: a new row with `board: always` waits for GitHub at `dispatch.ts:154`, and no import changes. |
| **The message goes hub first:** read with `readPlansAt` or `readShared`, save through `recordPortsOf`. Then `RemoteGit` for what has to stay live. The list last. Starting a process has its own words. | Zakas, Ford, agent. |
| A list outside `.run`/`.out` counts only with a second word. A `.run` on a prepared SQL statement doesn't count. | Zakas: `close/points.ts:110` returns `["push"]`, our own command. |
| One finding per file, with found and listed numbers and what to set. One sorted line per file in the JSON, no total. | Zakas and the agent: the hook shows three lines, and two branches that both edit a total conflict each time. |
| The rule leaves pure rule files alone. | Ford: they may not touch `Bun`, Git or a process today, and `contributor-hooks.test.ts:124` has room for one finding there. |
| Tests: a copy of `owner` fails with its path, `readPlansNow` fails, a command on the doors alone passes. The rule's name and exit 1 are asserted. | All four. A rule that throws exits 2. |

## Not adopted, and why

- **List every import of `systemRunner`** (Seemann). About 50 files, and a command on the good path needs a runner for `readPlansAt` too. Deferred to phase 7, which hands each command the local port.
- **Drop the exemption of `sync/write-ports.ts`** (Seemann). It is how a change is saved. Its live part is `fetchTip`, which the rule now catches.
- **Move `defaultBranch` out of `core/run.ts`** (Seemann). It asks `gh` only when `origin/HEAD` is missing. About 40 importers change for no new protection now. Phase 7.
- **Move `NETWORK` out of `core/remote-push.ts`** (Ford). Needed only when direct imports are counted.
- **Rename the rule** (agent). The phase and the code map name it, and the message explains it.
- **An async `RemoteGit`** isn't built (Seemann agrees). Phase 7.

## What stays open

A runner that is handed on, and a list held in a variable. Files that are on the list by name can start to wait in one more place through a helper. Phase 7's types close most of it.
