---
work: code
code: true
---

# Phase 2 — Only one way out

**Goal:** New code can reach GitHub or start a process only from the adapter folders.

**Outcome:** A new slow command is stopped before it ships. Nobody notices anything else. Old exceptions are listed and the list can only get shorter.

**Files to touch:**
- `bunfig.toml`
- a lint plugin next to it
- `skills/spec/tools/tests/{lint-boundaries,runtime-boundaries}.test.ts`
- `skills/spec/tools/tests/module-graph.ts`
- `AGENTS.md`
- `knip.jsonc`

## Implementation guidance

Anton asked for this: "Nothing else is allowed except this one approved path of doing things." Read [Ports and enforcement](../technical.md#ports-and-enforcement).

The rule denies by default. Today's bans name folders, so everything else is free, and `g.run(["push"])` passes because the variable isn't called `git`. The probe rule looked at the first word of the argument list and caught it.

The message says what to do: which port to use, and that a real exception goes on the list with its reason. It lands before the clean-up in phase 7, so the list starts long. Record exact counts, so a new call in a listed file is caught too.

**Traps**
- The lint hook after each edit has 1.8 s (`scripts/contributor-checks.ts`). Keep the plugin small.
- A plugin gets little type information, so it can't tell a local from a remote `Git`. The types do that in phase 7.
- Argument lists kept in a variable slip through. The import check behind helpers covers most of them. Don't chase the rest.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
