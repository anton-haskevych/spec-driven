---
name: spec-card
description: "Capture one card with the original request, optional tags, priority and due date."
argument-hint: "<card text>"
disable-model-invocation: true
---

In Claude, invoke the Skill tool with skill `spec-driven:spec` with args `card $ARGUMENTS`, then follow what it loads. This skill only routes: the modes, hooks and context pack all live in the main `spec` skill.

On other hosts without a Skill tool, read `../spec/SKILL.md` relative to this skill's folder and follow it with the arguments `card $ARGUMENTS`.

In Codex, follow the sibling [main skill](../spec/SKILL.md) using this package, `spec-card` and only the actual argument text. The alias supplies the mode. Stop on refusal.
