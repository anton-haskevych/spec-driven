---
name: spec-review
description: "Collegium review of a spec by five reviewer agents; applies the findings in one commit."
argument-hint: "<spec-name>"
disable-model-invocation: true
---

In Claude, invoke the Skill tool with skill `spec-driven:spec` with args `review $ARGUMENTS`, then follow what it loads. This skill only routes: the modes, hooks and context pack all live in the main `spec` skill.

On other hosts without a Skill tool, read `../spec/SKILL.md` relative to this skill's folder and follow it with the arguments `review $ARGUMENTS`.

In Codex, follow the sibling [main skill](../spec/SKILL.md) using this package, `spec-review` and only the actual argument text. The alias supplies the mode. Stop on refusal.
