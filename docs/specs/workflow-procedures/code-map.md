# Code Map for workflow procedures

Record the files a future agent needs to navigate the implementation.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/context/execute-job.ts` | Decides which work a phase's session may do. Pure | 2 |
| `skills/spec/tools/context/execute-delivery.ts` | The files for each job, their order, and what happens when the pack doesn't fit | 2 |
| `skills/spec/references/{start-phase,without-code,merge-back,review-correction}.md` | The steps before a claim, and the jobs beside code | 2 |
| `skills/spec/tools/context/existing-plan.ts` | Refuses prep and create for a spec that has a plan, before a mode is signalled | 4 |
| `skills/spec/references/phases.md` | Work kinds, waits and edges, cut out of `layout.md` so create can deliver them | 4 |
| `skills/spec/references/spin-off.md` | A spec found while working another one, cut out of `prep.md` | 4 |
| `skills/spec/tools/tests/planning-entry.test.ts` | Starting a plan through both entries, up to the procedure or the refusal | 4 |
| `skills/spec/tools/context/without-context.ts` | What an entry says when a mode that needs a plan found none. The plain `context` stays silent | 5 |
| `skills/spec/tools/tests/procedure-coverage.test.ts` | Every registered mode through both entries and a copied package: procedure, finished result, stop, long pack, missing guide | 5 |

| `skills/spec/tools/context/crew-delivery.ts` | The roles around a crew, the guides for each, and the briefing step for Claude's skill | 3 |
| `skills/spec/references/crew/{pr-moment,needs-you,notes,other-lines}.md` | Parts of the overseer's guide that wait for a trigger | 3 |
| `skills/spec/references/crew/{one-spec-start,one-spec-release,dead-ends}.md` | The start, releases and repairs of a one-spec crew, cut out of `one-spec.md` | 3 |
| `skills/spec/tools/tests/crew-delivery.test.ts` | Both hosts from the request to the role's procedure, with rotations and lost crews | 3 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/context/overview.ts` | Every mode's own guide arrives whole. `BESIDE_ITS_GUIDE` adds files to some, `withWorkflow` puts the answer together and names what doesn't fit | `gotcha-skill-text-over-30k-becomes-a-preview.md` (project) |
| `skills/spec/tools/runtime/personas.ts` | Picks and checks the reviewers for both hosts, at entry and after registration | |
| `skills/spec/tools/context/packs.ts`, `commands/context.ts` | Say whether the phase can go on, then offer the pack to the entry | |
| `skills/spec/tools/crew/assignment.ts` | What the crew record says about a launch, and who was sent elsewhere | `decision-worker-limits.md` |
| `skills/spec/tools/commands/crew/show-crew.ts` | The briefing. It names the role beside its answer | `decision-one-briefing-names-the-role.md` |
| `skills/spec/tools/context/request.ts` | `splitHold`, the one reading of `hold` | |
| `skills/spec/cloud-worker.md`, `tools/crew/cloud-brief.ts` | The whole text of a cloud worker | |
| `skills/spec/tools/{spec,codex}.ts`, `skills/spec/tools/runtime/codex/entry.ts` | Where each host adds its own part | |
| `skills/persona-council/SKILL.md` | Keeps a caller's question and guidance outside its word cap | |
| `agents/code-quality-reviewer.md` | Loads its two skills, lets the caller's contract win | `gotcha-agent-skills-need-the-plugin-prefix.md` (project) |

## External references

- [Entry and evidence](technical.md)
