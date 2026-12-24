---
kind: gotcha
paths: [skills/spec/SKILL.md, skills/spec/tools/hooks/**, hooks/hooks.json]
created: 2026-12-24T05:28:47-08:00
seen-in: [overseer-continuity]
---

# Hooks in a skill's frontmatter are gone once a chat is reopened

After `claude --resume`, and after `claude attach` on a chat that had ended, the hooks of a skill don't fire until the skill runs again. What a long chat must hear for its whole life goes into `hooks/hooks.json`, which belongs to the plugin.

Tried on 2.1.358 with a skill of its own: one step before `claude stop`, one after `claude attach`, and only the first one reached the hook. Claude ends an idle background chat after an hour, so every overseer can lose `after-step.ts` this way. That is why `hub-news.ts` tells it as well when to move its crew.
