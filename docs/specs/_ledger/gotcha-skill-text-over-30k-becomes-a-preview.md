---
kind: gotcha
paths: [skills/spec/tools/context/overview.ts, skills/spec/review.md, skills/spec/references/specialists.md, skills/spec/prep.md, skills/spec/create.md, skills/spec/references/phases.md, skills/spec/references/send.md, skills/spec/execute.md, skills/spec/references/start-phase.md, skills/spec/references/worker.md, skills/spec/oversee-crew.md, skills/spec/references/crew/one-spec.md, skills/spec/references/crew/one-spec-start.md, skills/spec/references/crew/succession.md, skills/spec/references/crew/start.md, skills/spec/babysit.md, skills/spec/resume.md, skills/spec/update.md, skills/spec/handoff.md, skills/spec/list.md, skills/spec/status.md, skills/spec/card.md]
created: 2026-12-30T03:03:20+00:00
seen-in: [workflow-procedures]
---

# Text a skill loads with `!` arrives whole up to 30,000 characters, above that only its first 2 KB does

Claude Code 2.1.358 saves the rest to a file. Whatever tells the agent to recover has to stand in the first 2 KB. The review procedure uses about 27,400, prep about 26,800, create about 25,300 and update about 21,500. Handoff (16,300) and update don't fit together, so handoff reads `update.md` when there is work to record. A resume pack over about 14,500 pushes its guide out, which is then named before the pack. `workflow-parity.test.ts` stops each at 28,000. Cut something before you add to it. `${CLAUDE_SKILL_DIR}` in that text stays as written, because only the skill's own file has it filled in.

A phase's procedure shares that room with its pack. For a direct code phase it takes about 18,600 and for a crew's worker about 24,200. When both don't fit, the pack stays in a file and the session has to read it first. So every sentence added to `execute.md`, `start-phase.md` or `worker.md` sends more packs there, and `execute-delivery.test.ts` keeps room for a pack of 10,000.

Claude's Bash tool has the same limit. A crew's briefing shares it with the guides for the role. The takeover of a named crew takes about 26,000, so a briefing over 3,000 pushes `one-spec.md` out and only names it. `crew-delivery.test.ts` guards that. Put what is needed only at a later moment into a file of its own under `references/crew/` and leave the trigger in `oversee-crew.md`.
