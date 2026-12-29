---
name: spec-oversee-crew
description: "Oversee a crew: keep background workers busy on the board's ready work, check each handoff, send finished PRs to babysitters."
argument-hint: "[spec-name]"
disable-model-invocation: true
---

In Claude, invoke the Skill tool with skill `spec-driven:spec` with args `oversee-crew $ARGUMENTS`, then follow what it loads. This skill only routes: the modes, hooks and context pack all live in the main `spec` skill.

On other hosts without a Skill tool, read `../spec/SKILL.md` relative to this skill's folder and follow it with the arguments `oversee-crew $ARGUMENTS`.

In Codex, follow the sibling [main skill](../spec/SKILL.md) using this package, `spec-oversee-crew` and only the actual argument text. The alias supplies the mode.

On both hosts stop the refused action. Only the responsible overseer may follow [documented crew recovery](../spec/oversee-crew.md#crew-recovery) within the original assignment.
