---
name: spec-handoff
description: "Close the session: learnings to the ledger, pending state to the phase's in-flight file, commit."
argument-hint: "<spec-name>"
disable-model-invocation: true
---

In Claude, invoke the Skill tool with skill `spec-driven:spec` with args `handoff $ARGUMENTS`, then follow what it loads. This skill only routes: the modes, hooks and context pack all live in the main `spec` skill.

On other hosts without a Skill tool, read `../spec/SKILL.md` relative to this skill's folder and follow it with the arguments `handoff $ARGUMENTS`.

In Codex, read the sibling [main skill](../spec/SKILL.md) and follow its native entry. Pass this alias’s absolute SKILL.md path as `--skill` and only the actual argument text as `--request`. The entry supplies the mode. Stop on refusal.
