# 6a.4 · Validation after plan creation

The installed 2.93.3 author showed an unexpected failure after the initial recon. The guide at HEAD was still the published prep stub. The working guide and the one-phase record both said draft. Validation after apply told the author to undo the status. Publication of the prose stopped.

## Path

- `skills/spec/create.md:140,150,337–352` replaces prep with a draft, then applies the board plan. Project taxonomy can map a stage to active.
- Under `skills/spec/tools/`, `commands/plan.ts:49–71` stores the starting commit and guide fields, confirms the plan and writes progress. `plan/read-plans.ts:78–106,134–141` supplies local record evidence.
- `hooks/spec-file-check.ts:61–64,87–92` checks for an upgraded record but discards the actual status. `hooks/frozen-plan-edits.ts:35–39` compares the guide with HEAD. The hook and `commands/doctor-file.ts:34` use the same check.
- `tests/ordinary-planning.ts:84,100,130–137` wrote headings without status and skipped validation at this point. `tests/spec-field-commands.git.test.ts:97–115` checks an actual conflicting edit.

## First test

Give the configured planning fixture real prep and draft headers. Before committing the guide, expect the packaged create command's file doctor to pass. Expect the current code to report a changed status. Run the ordinary planning filter in `pilot-workspace.git.test.ts`. Preserve a check for actual divergence. No new repository is needed. The fixture has 198 lines, the checker 136 and its pure comparison 68.
