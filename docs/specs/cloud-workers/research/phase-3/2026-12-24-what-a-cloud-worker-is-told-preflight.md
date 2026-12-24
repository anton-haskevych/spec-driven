# Phase 3 preflight: what a cloud worker is told (2026-12-24)

## Findings that change the plan

1. **A pointer to `execute.md` reaches nobody outside this repo** (`technical.md` → *Brief*: "It names the section *Cloud worker*"). The CRM checkout has no
   plugin files, and a plugin installed on a cloud machine can be of another version than the overseer that reads the commits. The section has to
   travel in the brief, taken from the overseer's own `execute.md`, so there is still one copy of the rules.
2. **Phase block and ledger block are not enough.** The answer to a question a former worker asked stands only in the hand-off notes on the board
   (`context/in-flight.ts:10`). Without them a phase that starts again asks the same thing again.
3. **`gates --name` can't be run there** (`execute.md` §6 step 3). The brief writes out the lines of the gates the settings name.
4. **The approval rules contradict each other.** `execute.md` §3 lets a crew worker tick a `crew.self-approve` gate. `crew/rules/cloud-report.ts:122` turns
   every approval in a commit into a problem. The section has to say which one holds.
5. **45 minutes of silence is normal work here** (`technical.md` → *One lifecycle*). A sentence in the section is cheaper than another state.

## The canon against the plan

- Single source of truth: rules in `execute.md`, commit notes in it too. `technical.md` keeps the contract, `cloud-report.ts` reads it. A test holds
  the example in the section against the reader.
- SRP: `renderBrief` answers for workers on this computer and changes with claims and ship modes. The cloud brief is a module of its own.
- Dependency rule: `crew/` may import `context/`, `playbook/` and `lessons/`. Nothing here needs a host adapter or a command.
- Pure functions: the text comes from a function over plain data. One small function beside it reads the files of the folder.
- Extract on the second use: `projectLessonsBlock` leaves `packs.ts` for a file of its own and takes its hint as an argument.

## Amendments

1. `crew/cloud-brief.ts`: `renderCloudBrief(input)` over plain data, and `cloudBriefFrom(tree, …)` that reads settings, gates, ledger index, project
   lessons and the section. Phase 4 passes the state of the spec, which it has from `readPlansAt`.
2. `context/project-lessons.ts` out of `packs.ts`, output unchanged.
3. `execute.md` → *Cloud worker*, written so it can be read without the rest of the file: no links, no `${CLAUDE_SKILL_DIR}`.
4. It names what it replaces: §1 (place, join, claim, push), §3 forks and approvals, §6 step 6, §8 handoff, §9, §10, *Crew worker*.
5. `oversee-crew.md`: one section at the end, one line that points to it. Nothing in the everyday sections.
6. `crew-brief.md` says that a cloud worker gets another text. `SKILL.md` → *Tools* names `--cloud`.

## Defaults applied

- No `spec.ts` at all in the cloud, also not to read: what it would say is in the brief, and what it would write can't leave the machine.
- No extra reviewer before "done" as a rule. A worker here has none either. The overseer can ask for one with `--note`.
- An approval stops a cloud worker only where work behind it needs the answer. The delivery asks for one that is still open.

## Forks for you

None.
