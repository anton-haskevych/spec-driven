---
kind: decision
applies-to: [phase 1, 3, 4, 5]
created: 2026-12-30T00:46:27-08:00
---

# The stub guide carries what the brief leaves out, until the plan has it

- Prep writes two optional sections into the stub `CLAUDE.md` and shows them at the brief stop: `## Requested deliverables` with `- [D1] …` lines, and `## For the plan`. So a guide can declare results **before any plan exists**. A check for coverage must not complain about a spec in prep.
- A seed is folded into the stub once. Create reads the stub and opens the seed only when the stub keeps nothing. Two live copies of a limit would compete.
- Create moves *For the plan* into design, technical plan and phases, then replaces the stub. The labels stay. The task that delivers a result **ends** with its label.
- Authors gave one requested comparison three to five labels. Every label had a task.
- The phase's facts stand in the first paragraph of *Implementation guidance* (`references/templates.md` → *The opening paragraph*).
- **Room:** each answer has to stay below 28,000 characters (`workflow-parity.test.ts`). With phase 1's `phases.md` create has about 190 left, prep about 220. `references/phases.md` counts in create, `references/send.md` in both. Cut a repeated line for each one you add.
