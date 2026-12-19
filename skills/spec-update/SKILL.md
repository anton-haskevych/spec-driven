---
name: spec-update
description: "Tick finished sub-items, record durable learnings, keep the code map current."
argument-hint: "<spec-name>"
disable-model-invocation: true
---

In Claude, invoke the Skill tool with skill `spec-driven:spec` with args `update $ARGUMENTS`, then follow what it loads. This skill only routes: the modes, hooks and context pack all live in the main `spec` skill.

On other hosts without a Skill tool, read `../spec/SKILL.md` relative to this skill's folder and follow it with the arguments `update $ARGUMENTS`.

In Codex, follow the sibling [main skill](../spec/SKILL.md) using this package, `spec-update` and only the actual argument text. The alias supplies the mode. Stop on refusal.
