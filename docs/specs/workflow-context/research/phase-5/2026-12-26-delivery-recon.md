# Phase 5 delivery recon

## Seam

Paths below are in skills/spec/tools. Two read-only explorers traced the entry and producer paths. No tests ran.

- ../SKILL.md:36–43 sends taxonomy before the quoted stdin call. spec.ts:8–20 still knows when stdin denotes loading. codex.ts:17–24 handles identity, permissions and a single dispatch. runtime/codex/invocation.ts:35–40 selects crew overseer directly. runtime/codex/entry.ts:12–24 currently gets only text. runtime/codex/personas.ts:25–37 combines role checks, capacity advice and duplicate sequencing.
- dispatch.ts:65–74,122–150 preserves warnings, local and published reports. commands/context.ts:89–132 returns empty for unrelated conditions including normal review and unresolved routes. Lines 136–172 know the real mode, lifecycle and selection. context/packs.ts:44–51,93–118 and context/worker-startup.ts:23–31,69–89 own readiness and stops. context/worker-result.ts:5–11 counts bytes before the appendix.
- context/babysit-pack.ts:31–53 knows the actual group, hold and remaining phases. commands/crew.ts:15 and commands/crew/crew-commands.ts:46,69–77 lead to commands/crew/show-crew.ts:33–53, where a late arrival can be refused even with no active crew.

## Reuse

Reuse context/request.ts:9–32, ordered Bun Markdown output as in tests/workflow-parity.test.ts:59–62 and the package's own files. core/markdown.ts:26–51 groups by H2 and loses order. Avoid inferring permission from the assembled answer. Keep retained output independent of presentation.

## Testing estimate

Extend tests/codex-entry.test.ts:103–149 with the real project override and a long taxonomy. Run bun test ./skills/spec/tools/tests/codex-entry.test.ts. Expect the first council paragraph to be absent before taxonomy. Existing shell probes at tests/skill-hook-wiring.test.ts:29–54 cover quoting only. Exercise actual interpolation and keep raw calls unchanged. Extend tests/context-startup.test.ts:17–75,132–186 and tests/crew-rotate.test.ts:102–137. Supply a clean status runner and stable references for a healthy worker. commands/context.ts is 236 lines, tests/workflow-parity.test.ts 210. Keep policy out of the I/O-heavy loader. A fresh local origin and separate author are needed for the numbered review.
