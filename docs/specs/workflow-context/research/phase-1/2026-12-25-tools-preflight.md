# Preflight for the tool catalog

## Findings that change the plan

- At skills/spec/tools/tests/commands-table.test.ts:29–30 only the first action of the grouped example in skills/spec/SKILL.md:130 is visible. Validate the alternatives and quoted entry paths. A scan for arbitrary prose after spec.ts would misread oversee-crew.md:60.
- Bun 1.5 heading IDs collapse the two hyphens of the Stage B link pinned at tests/skill-startup.test.ts:8. Use GitHub heading semantics with Bun Markdown events.
- The import index at tests/real-git/debt-scan-imports.ts:30–55 ignores Markdown. Protect changes and deletions separately from the ordinary edited-test priority at scripts/phase-tests.ts:10.

## Engineering principles against the change

Keep the package boundary in runtime/package/candidate.ts:15 and the instruction checks in tests. The CLI already owns path selection. Use one guide inventory for the script, command and link readers. Keep dispatch and phase vocabulary with dispatch.ts and commands/phase.ts:18–33. These are clean code, dependency direction and single responsibility decisions. Domain modeling is inapplicable to the document move.

## Amendments

1. Land the selector and nested checks as a separate green change. Extend the proposed selector test to preserve unrelated behavior. Challenge the new checks with broken nested examples.
2. Use explicit required assets and exercise their removal in the copied package. Keep the batch doctor rule visible before saving. Keep session recovery local to the caller.
3. Count instructions on the start paths separately from package fingerprint I/O. Compare command examples to commands/{trees,claim,session,board}.ts at lines 26,20,23,12 and board.ts:79–81.

## Defaults applied

Group tools by operation and keep the existing Tools heading.

## Forks for you

None.
