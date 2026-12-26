# Phase 1 — Every phase says its kind

**Goal:** A phase stores one of five kinds, the kind can be changed, and a new phase without one is refused.

**Outcome:** Every new phase says whether it is design, code, setup, a check or a question for someone, and a wrong one can be corrected. Low risk: older plugin versions ignore the new field.

**Files to touch:**
- skills/spec/tools/core/work-kind.ts (new)
- skills/spec/tools/core/spec-state.ts
- skills/spec/tools/plan/docs/phase-doc.ts
- skills/spec/tools/plan/apply.ts, skills/spec/tools/plan/plan-intents.ts, skills/spec/tools/plan/ops/{add,set,split}.ts
- skills/spec/tools/phases/{args,set,split,template}.ts
- skills/spec/tools/doctor/task-phases.ts
- skills/spec/{SKILL,create}.md and references/{layout,templates,plan-changes}.md
- skills/spec/tools/ready/{ready-set,refs}.ts, plan/{join-tasks,docs/release-checks,ops/change,revision/transfer,revision/approvals}.ts, record/layout.ts
- skills/spec/tools/plan/{join,state-source,record-tick,ops/tick}.ts and skills/spec/tools/questions/gate.ts

## Implementation guidance

Ship the implicit order rule here. Compare code, setup, code before and after join, including a partially declared plan and an explicit wait. Exercise redirects and nested deletion through the actual stored patch. Reject new release waits on non-shipping targets. Keep design approval upstream of code through plan revision.

Test the pre-change sender on a second machine against a converted record. Check the refused edit leaves the task and question intact, recovery retains the evidence and unrelated specs stay writable. Join two conflicting copies in both directions. Test a queued setup tick after conversion to code and the reverse. Keep completed evidence and gate questions attached to the right work. Verify failed conversions leave the plan unchanged. Validate the original draft before its `code: true` default.

Start with the value type, then reading (lenient), then writing (strict). `technical.md` lists every place a phase is rewritten: `work` and `why` must survive all of them, and both splits also have to stop losing `gate`. Keep writing `code`. Don't fold the `!phase.code` reads into one predicate: they ask four different questions (craft recon). The doctor's guess from a phase's name (`SELF_CHECK`) goes once the kind is known; keep it for old phases.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
