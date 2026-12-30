# Code Map for workflow procedures

Record the files a future agent needs to navigate the implementation.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/context/execute-job.ts` | Decides which work a phase's session may do. Pure | 2 |
| `skills/spec/tools/context/execute-delivery.ts` | The files for each job, their order, and what happens when the pack doesn't fit | 2 |
| `skills/spec/references/{start-phase,without-code,merge-back,review-correction}.md` | The steps before a claim, and the jobs beside code | 2 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/context/overview.ts` | `WHOLE_PROCEDURE` lists the modes whose guides arrive whole, `withWorkflow` puts the answer together | `gotcha-skill-text-over-30k-becomes-a-preview.md` (project) |
| `skills/spec/tools/runtime/personas.ts` | Picks and checks the reviewers for both hosts, at entry and after registration | |
| `skills/spec/tools/context/packs.ts`, `commands/context.ts` | Say whether the phase can go on, then offer the pack to the entry | |
| `skills/spec/tools/crew/assignment.ts` | What the crew record says about a launch, and who was sent elsewhere | `decision-worker-limits.md` |
| `skills/spec/tools/{spec,codex}.ts`, `skills/spec/tools/runtime/codex/entry.ts` | Where each host adds its own part | |
| `skills/persona-council/SKILL.md` | Keeps a caller's question and guidance outside its word cap | |
| `agents/code-quality-reviewer.md` | Loads its two skills, lets the caller's contract win | `gotcha-agent-skills-need-the-plugin-prefix.md` (project) |

## External references

- [Entry and evidence](technical.md)
