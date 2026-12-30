---
kind: gotcha
paths: [skills/spec/tools/context/overview.ts, skills/spec/review.md, skills/spec/references/specialists.md, skills/spec/prep.md, skills/spec/create.md, skills/spec/references/phases.md, skills/spec/references/send.md, skills/spec/execute.md, skills/spec/references/start-phase.md, skills/spec/references/worker.md]
created: 2026-12-30T03:03:20+00:00
seen-in: [workflow-procedures]
---

# Text a skill loads with `!` arrives whole up to 30,000 characters, above that only its first 2 KB does

Claude Code 2.1.358 saves the rest to a file. Whatever tells the agent to recover has to stand in the first 2 KB. The review procedure uses about 27,500, prep about 26,700 and create about 25,300. `workflow-parity.test.ts` stops each at 28,000. Cut something before you add to it. `${CLAUDE_SKILL_DIR}` in that text stays as written, because only the skill's own file has it filled in.

A phase's procedure shares that room with its pack. For a direct code phase it takes about 18,600 and for a crew's worker about 24,200. When both don't fit, the pack stays in a file and the session has to read it first. So every sentence added to `execute.md`, `start-phase.md` or `worker.md` sends more packs there, and `execute-delivery.test.ts` keeps room for a pack of 10,000.
