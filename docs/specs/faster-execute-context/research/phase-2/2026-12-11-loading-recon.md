# Phase 2 startup recon · 2026-12-11

Two read-only explorers covered selection and workflow instructions. Paths below start under skills/spec.

## Seam and reuse

- execute.md:7–36 skips its own checks on the supplied-pack route. resume.md:19–27,50–81 repeats handoff reads and selection. Its B.0 and B.5 at 94–152 skip interrupted research and turn “load” into work. Keep one Stage B with native-entry.md:38–40,76–87 for transport.
- execute.md:42–62 can switch trees, join or retry on claim refusal. Assent has to survive those changes. The lane merge already knows its pack is stale.
- tools/commands/context.ts:124–141 and tools/context/packs.ts:43–61 already bind pilot orientation. tools/context/select-phase.ts:16–26 substitutes on a miss. Use the current graph node and ready set. tools/graph/nodes.ts:93–99 and tools/board/lanes.ts:43–46 distinguish lifecycle from readiness.

## Testing estimate

tools/tests/context-fixture.ts:7–26 and pilot-context.test.ts:11–47 supply temporary plans and native orientation. Use command-deps.ts:18 and read-plans.test.ts:20–43 for a record with upgraded fields. Supply the stable files explicitly for walkthroughs. No external services or extraction needed. Keep new tests beside skill-wiring.test.ts (227 lines) and context-command.test.ts (192). Markdown assertions cannot measure reads. Observe a disposable run separately, with simulated claims and host delivery clearly identified.
