# Phase 8 recon: two shared skills (2026-12-23)

One wave, one explorer, plus the worker's own reading. Sources: `~/.claude/skills/proof-showcase` (PS), its
`references/page-template.html` (T), `~/.claude/skills/widen-then-cut` (W).

## The seam

- Both hosts find a skill by its folder. Codex: `.codex-plugin/plugin.json` points at `./skills/`. Claude: default discovery.
- `skills/spec/tools/runtime/codex/candidate.ts:23` (`REQUIRED`) must name each skill. Its test
  (`codex-candidate.test.ts:87,97-101`) removes every `skills/*/SKILL.md` and expects a refusal.
- `docs/specs/codex-runtime-support/workflow-parity.md:96-106` must have a row per skill (`workflow-parity.test.ts:137-153`).
- `README.md:74-82` lists the skills. No test.
- `fast-spec-operations` moves `candidate.ts` to `runtime/package/` with git seeing a rename, so a one-line edit merges.

## What the copies assume that isn't true elsewhere

- PS:32 chrome-devtools MCP, PS:49-50 its tool names and Mantine, PS:58-60 Claude's Artifact tool. No words for a missing one.
- PS:38-40 and all of T: a CRM example with dance passes. `AGENTS.md:9`: the plugin knows no project's domain.
- PS:46 `ops/logs/`, a folder of one project. T has no doctype or charset and its `shots/` path differs from where PS:47 saves.
- W:81 `explore-waves`, which lets only three named callers start it (`explore-waves/SKILL.md:14-18`).
- W:95 bare `persona-council`. The house form is `spec-driven:<name>`, with "in Codex, read the bundled …" (`execute.md:81`, `prep.md:52`).
- W's description matches almost any fix or design request, also inside a phase that `/spec execute` already runs. Its quick
  pass ends in "stop and say it" (W:64), which would interrupt an approved plan.

## Tests

First test: the existing `codex-candidate.test.ts` "the installed workflow requires its instructions…". It was tried with a
probe folder and fails with `ok: true` until `REQUIRED` names the skill. `workflow-parity.test.ts` "canonical agents and support
skills…" fails until the table has the row. No new test needed. `bun run verify` picks both because `candidate.ts` changes; with
only Markdown changed it would pick neither (`scripts/phase-tests.ts:28-32`).
