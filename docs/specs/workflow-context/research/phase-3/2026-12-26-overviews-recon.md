# Phase 3 recon, 26 December 2026

## The seam

- From skills/spec/, SKILL.md:36–43 supplies Claude's taxonomy and context. SKILL.md:70–96 and :202–232 dispatch direct and inferred jobs. The same files serve aliases. In tools/, runtime/codex/invocation.ts:28–40 selects a request, codex.ts:17–24 dispatches it and runtime/codex/entry.ts:5–22 adds mode-specific materials only to skill invocations. A bare name can return resume context while the conversation calls for critique. An unbound execute can pick a review row (execute.md:13–18).
- Review.md:3–17 separates sender and lead. Lines 42–54 require corrections and refreshed inputs before specialists. Resume.md:90–122 distinguishes loading from authority. Execute.md:111,216–270 separates a code council, limited recovery and task evidence. Handoff.md:19–28 conditionally enters update. Oversee-crew.md:70–82,240–253 owns succession. Babysit.md:9–32 preserves a hold.
- Each guide currently starts with prose at line 3. The twelve openings are the deliverable. Later phases own extraction of conditional detail and automatic delivery.

## Reuse

Tools/tests/workflow-parity.test.ts:49–86,123–134 checks dispatch, aliases and specialist headings. Tests/skill-wiring.test.ts:19–49,100–148 and skill-startup.test.ts:10–18 cover links and detailed steps. Tests/codex-entry.test.ts:100–119 exercises real request decoration with a disposable tree. Codex-review.test.ts:30–52 covers overrides in isolation.

## First test and obstacles

Run bun test ./skills/spec/tools/tests/skill-startup.test.ts against review.md. Require the opening immediately after the title to distinguish the sender and order registration, council corrections and five specialists. Expect failure at the missing Overview. Do not count later headings or prompts. Core/markdown.ts:26–51 groups by last H2 and loses boundaries. Startup has 19 lines, wiring 196, parity 192. No live Git, new fixture infrastructure or I/O extraction is needed.
