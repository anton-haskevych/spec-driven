---
kind: gotcha
paths: [agents/**]
created: 2026-12-30T03:03:20+00:00
seen-in: [workflow-procedures]
---

# In an agent's `skills:` write `spec-driven:<name>`: `<name>@spec-driven` loads nothing and says nothing

Claude Code 2.1.358 preloads `plugin:name` and a bare `name`. An entry `name@plugin` is skipped without a word, so the quality reviewer ran without both of its skills. Codex gets only the body, so the body also says where the skills are.
