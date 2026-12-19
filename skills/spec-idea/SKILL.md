---
name: spec-idea
description: "Capture an idea into the backlog: a title, a short note, optional tags, priority and due date."
argument-hint: "<idea text>"
disable-model-invocation: true
---

In Claude, invoke the Skill tool with skill `spec-driven:spec` with args `idea $ARGUMENTS`, then follow what it loads. This skill only routes: the modes, hooks and context pack all live in the main `spec` skill.

On other hosts without a Skill tool, read `../spec/SKILL.md` relative to this skill's folder and follow it with the arguments `idea $ARGUMENTS`.

In Codex, follow the sibling [main skill](../spec/SKILL.md) using this package, `spec-idea` and only the actual argument text. The alias supplies the mode. Stop on refusal.
