# Phase 4 — Agents take code first and wait only for what it needs

**Goal:** Open setup, checks and questions don't hold up code or keep a finished build open.

**Outcome:** Agents go on coding while setup and questions are open, and a finished build counts as finished. When code does wait for someone, you see why.

**Files to touch:**
- skills/spec/tools/core/ (holdsSpecOpen)
- skills/spec/tools/ready/ready-set.ts
- skills/spec/tools/context/select-phase.ts
- skills/spec/tools/graph/nodes.ts
- skills/spec/tools/crew/completion.ts, skills/spec/tools/commands/crew/crew-board.ts
- skills/spec/tools/cards/attention.ts
- skills/spec/tools/tests/simulator/
- skills/spec/{execute,oversee-crew}.md
- skills/spec/tools/{ready/refs,plan/join,plan/state-source,close/plan-facts}.ts

## Implementation guidance

Start from merged A and B. Extend B’s closure decision, preserving its release test. Compare the same implicit and justified explicit waits before and after joining a file plan. Preserve ownership, publication, PR and unanswered approval protections when distinguishing crew work from remaining setup.

Feed the eligibility facts to each caller. Whole-spec waits use the applicable phases, including across specs. Named waits and named card coverage keep their own obligations. A crew reports remaining work after its existing delivery checks. Test an open setup, a non-blocking ask and a blocked check separately. Old phases that only say "no code" keep holding, so nothing changes for a spec nobody touched. Crews still launch code only. Per AGENTS.md, break the new rule once on purpose and see that the simulator notices.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
