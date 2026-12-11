---
name: spec-babysit
description: "Carry one PR group's PR to merged: wait on CI, fix what breaks, merge on green."
argument-hint: "<spec-name> <pr-group>"
disable-model-invocation: true
---

In Claude, invoke the Skill tool with skill `spec-driven:spec` with args `babysit $ARGUMENTS`, then follow what it loads. This skill only routes: the modes, hooks and context pack all live in the main `spec` skill.

On other hosts without a Skill tool, read `../spec/SKILL.md` relative to this skill's folder and follow it with the arguments `babysit $ARGUMENTS`.

In Codex, read the sibling [main skill](../spec/SKILL.md) and follow its native entry. Pass this alias’s absolute SKILL.md path as `--skill` and only the actual argument text as `--request`. The entry supplies the mode. Stop on refusal.
