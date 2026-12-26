# Phase 4 — Load special procedures only when needed

**Goal:** Move conditional details behind clear triggers and preserve every applicable step.

**Outcome:** Local crews, authors and individual workers can skip unrelated instructions while retaining their own recovery paths.

**Files to touch:**
- skills/spec/{SKILL,oversee-crew,execute,review,native-entry,create,update,handoff,babysit}.md, other layout callers and new skills/spec/references/ files
- skills/spec/tools/runtime/package/candidate.ts
- skills/spec/tools/{graph/spec-fields,crew/prepare-worker,hooks/overseer-lines,commands/crew/cloud-filling}.ts for effective settings and generated pointers
- skills/spec/tools/tests/{workflow-parity,skill-wiring,skill-send-wiring,skill-close-wiring,crew-one-spec-wiring,commands-table,codex-candidate}.test.ts

## Implementation guidance

Keep short entry rules and common duties visible. Separate startup, succession, rotation, one-spec and cloud procedures. Retain short §6–8 routes in oversee-crew.md. Follow the messages from `tools/hooks/overseer-lines.ts` and `tools/commands/crew/cloud-filling.ts` to the packaged procedures. A paused crew stays paused. A late successor stops. The outgoing owner continues until transfer is confirmed and knows how to recover if it fails.

Move the embedded layout reference's templates, ledger formats, research naming, plan-edit detail and publication recovery to their consuming steps. Replace the unconditional load instruction with a small index. Preserve universal constraints and warnings where decisions happen. Update Markdown links, prose pointers and the checks that read the old locations. Show an ordinary local overseer can skip authoring and cloud references.

Keep the review lead's five-report obligation visible. At delegation share the common inputs and verbatim output contract. Use the selected persona for its lens. Retain five named prompts with unique requirements, including project lessons for prior art. Check bindings against the actual packaged targets and preserve project overrides.

Follow the generated brief in `tools/crew/brief.ts` and the handoff link to `execute.md#crew-worker`. Keep that heading and the one-spec entry as short routes to the extracted rules. Test through those routes, including a merge-back-only assignment and the default final PR hold. Bind PR replies to the displayed order in both Draft-first and Babysit-first projects. Choosing Draft must never start a babysitter.

At the PR step preserve effective ship precedence across execute, handoff and babysit. Use the existing plan-backed field resolution in `tools/graph/spec-fields.ts` and `tools/crew/prepare-worker.ts`. An upgraded record owns the field even when unset. Use the file only when it still owns that field, then apply project fallback and the applicable mode default. Preserve explicit holds, approved reviews and the final PR's default hold. Exercise a board hold over a stale file auto and a cleared field. Inspect the launch request, including `hold`. No new ship setting or command.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
