# Code Map for workflow procedures

Record the files a future agent needs to navigate the implementation.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/context/overview.ts` | `WHOLE_PROCEDURE` lists the modes whose guides arrive whole, `withWorkflow` puts the answer together | `gotcha-skill-text-over-30k-becomes-a-preview.md` (project) |
| `skills/spec/tools/runtime/personas.ts` | Picks and checks the reviewers for both hosts, at entry and after registration | |
| `skills/spec/tools/{spec,codex}.ts`, `skills/spec/tools/runtime/codex/entry.ts` | Where each host adds its own part | |
| `skills/persona-council/SKILL.md` | Keeps a caller's question and guidance outside its word cap | |
| `agents/code-quality-reviewer.md` | Loads its two skills, lets the caller's contract win | `gotcha-agent-skills-need-the-plugin-prefix.md` (project) |

## External references

- [Entry and evidence](technical.md)
