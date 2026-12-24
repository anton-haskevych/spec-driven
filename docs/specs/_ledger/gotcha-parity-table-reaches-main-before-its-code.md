---
kind: gotcha
paths: [skills/spec/tools/dispatch.ts, skills/*/SKILL.md, skills/spec/tools/tests/workflow-parity.test.ts]
seen-in: [cloud-workers]
created: 2026-12-23T19:40:50-08:00
---

# The parity table can reach main before the command it lists

`workflow-parity.test.ts` compares the commands and skills in the code with `docs/specs/codex-runtime-support/workflow-parity.md`.
That file is a spec document, so publishing docs can land it on main before the code that adds the command. Then the test fails
on main and in every other branch. Look for the name in open branches before you take the row out.

On 2026-12-23 `edits` was in the table on main while the command existed only on `fast-spec-operations`' branch. The same day
`publish-docs cloud-workers` took that spec's new row to main too: it sends every changed file under `docs/specs/`, not only the
spec it names. So add a new row in the last commit before the PR, after the last `publish-docs`, and send it with `push`.
