# Code Map — Workflow context

Load-bearing files this spec depends on or introduces.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/references/tools/` | Operation guides linked from the Tools index and individual callers | phase 1 |
| `skills/spec/tools/tests/instructions.ts` | Guide inventory for validation and focused selection | phase 1 |
| `skills/spec/references/crew/` | Board start, succession, rotation, named runs and cloud events | phase 4 |
| `skills/spec/references/{worker,pr-gate,specialists}.md` | Assignment rules, PR replies and review delegation | phase 4 |
| `skills/spec/references/{layout,templates,writing,ledger,plan-changes,send}.md` | Spec creation, writing, revision and publication recovery | phase 4 |
| `skills/spec/tools/context/overview.ts` | Reads the selected guide opening and supplies the full guide path | phase 5 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/SKILL.md` | Hooks, interpolation, Tools index, routing and numbered menus | |
| `skills/spec/native-entry.md` | Literal review arguments, assignment and continuation prefixes | `ledger/decision-review-handoff.md` |
| `skills/spec/create.md` | First review choice and author boundary | |
| `skills/spec/idea.md`, `skills/spec/prep.md` | Capture and brief decisions before planning | |
| `skills/spec/update.md` | Phase closure versus full handoff | |
| `skills/spec/status.md`, `skills/spec/list.md` | Report-only requests and source limits | |
| `skills/spec/review.md` | Council corrections, specialist reports and actual credits | `ledger/decision-review-handoff.md` |
| `skills/spec/babysit.md` | Checked PR opening, existing PRs, interrupted waits and holds | |
| `skills/spec/execute.md` | Entry paths that skip sections or change ownership | |
| `skills/spec/resume.md` | Entry paths that skip sections or change ownership | |
| `skills/spec/handoff.md` | Entry paths that skip sections or change ownership | |
| `skills/spec/oversee-crew.md` | Entry paths that skip sections or change ownership | |
| `skills/spec/tools/commands/launch.ts` | Host selection and first message | |
| `skills/spec/tools/launch/open-chat.ts` | Host selection and first message | |
| `skills/spec/tools/crew/brief.ts` | Phase and PR group instructions for both hosts | |
| `skills/spec/tools/crew/start-request.ts` | Worker pointers and rotation prompts | |
| `skills/spec/tools/runtime/package/candidate.ts` | Required files, aliases and personas | |
| `skills/spec/tools/runtime/package/contents.ts` | Required files, aliases and personas | |
| `skills/spec/tools/spec.ts` | Startup versus raw calls | |
| `skills/spec/tools/codex.ts` | Startup versus raw calls | |
| `skills/spec/tools/dispatch.ts` | Carries the initial workflow selection through one dispatch | `ledger/principle-startup-results.md` |
| `skills/spec/tools/commands/crew.ts`, `commands/crew/crew-commands.ts` | Carry selection to the existing live briefing | |
| `skills/spec/tools/context/{phase-block,in-flight}.ts` | Distinguish missing tasks and handoffs from recoverable links | |
| `skills/spec/tools/runtime/codex/invocation.ts` | Native routing, decoration and overrides | |
| `skills/spec/tools/runtime/codex/entry.ts` | Native routing, decoration and overrides | |
| `skills/spec/tools/runtime/personas.ts` | Reviewer selection for both hosts, decoration and overrides | |
| `skills/spec/tools/context/request.ts` | Recognized modes, no-pack results, live briefing and standing ship mode | |
| `skills/spec/tools/commands/context.ts` | Recognized modes, no-pack results and live briefing | |
| `skills/spec/tools/commands/crew/show-crew.ts` | Recognized modes, no-pack results and live briefing | |
| `skills/spec/tools/context/worker-startup.ts` | Stops and recoverable output | |
| `skills/spec/tools/context/packs.ts` | Stops and recoverable output | |
| `skills/spec/tools/context/worker-result.ts` | Stops and recoverable output | |
| `scripts/phase-tests.ts` | Focused selection, commands and packaged instructions | |
| `skills/spec/tools/tests/commands-table.test.ts` | Focused selection, commands and packaged instructions | |
| `skills/spec/tools/tests/workflow-parity.test.ts` | Focused selection, commands and packaged instructions | |
| `skills/spec/tools/tests/skill-wiring.test.ts` | Relative links, anchors and topic coverage | `ledger/principle-guide-checks.md` |
| `skills/spec/tools/tests/skill-startup.test.ts` | Same-chat transitions and Stage B | `ledger/principle-startup-results.md` |
| `skills/spec/tools/tests/codex-entry.test.ts` | Reviewer override validation on the destination request | `ledger/principle-startup-results.md` |
| `skills/spec/tools/tests/codex-candidate.test.ts` | Missing guide checks in a package copy | |
| `skills/spec/tools/context/babysit-pack.ts` | Group readiness and hold | |
| `skills/spec/tools/graph/spec-fields.ts` | Effective field precedence | |
| `skills/spec/tools/crew/prepare-worker.ts` | Assignment and ship mode | |
| `skills/spec/tools/crew/message-text.ts` | Waking a held sitter | |
| `skills/spec/tools/hooks/overseer-lines.ts` | Rotation pointer | |
| `skills/spec/tools/commands/crew/cloud-filling.ts` | Cloud recovery pointer | |

## External references

-
