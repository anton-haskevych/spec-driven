# Phase 6 read paths, 2026-12-18

One wave covered status and discovery, then runner and transcript behavior. Paths below are relative to skills/spec/tools unless noted.

## Seam and reuse

- Both hosts reach commands/managed-status.ts:151–157. Its read at 123 uses runtime/codex/managed.ts:119–135,177 and board/load.ts:139–145. Only published status can skip pr/gh-lists.ts:16–22. Keep the default branch fallback in core/run.ts:103 and status verification at commands/managed-status.ts:96–146.
- board/load.ts:148–160 repeats workspaces/list via claims/held.ts:15 and workspaces/scan.ts:23. Follow the runtime reader at board/load.ts:127–135. board/local-work.ts:9–17 uses workspaces/changes.ts:66–95. Failed status retains stale counts, unavailable ahead still gives edits.
- core/spec-folders.ts:22–32,63–65 sorts every spec. Check exact names against discovery, including case-only misses, reserved names, punctuation and nested duplicates. graph/nodes.ts:51–56 can consume an inventory from mainline/load.ts:73–79 and commands/ready.ts:47–59.
- Reuse core/git.ts:63–69 at runtime/planning.ts:75–80 and runtime/codex/ordinary-work.ts:97–101. core/run.ts:61–75 drains both pipes concurrently. Keep exit-time deadline checks. Keep byte comparisons in runtime/codex/planning-entry-local.ts:162 separate from text checks at 30,173 and publish/managed-sync.ts:121. record/document.ts:7–23 duplicates core/json.ts:2 and core/frontmatter.ts:32.
- sessions/transcript.ts:16,28–47 reads a whole file and parses old messages. tests/transcript-lines.ts:2–6 supports mixed blocks and malformed lines.
- Bun migration precedes measurements. Repo package.json:6–11, scripts/version.py:22–65 and runtime/codex/candidate.ts:53 govern actual gates and exported assets. tests/real-git/fast-tier.ts:9–30 checks the child even when tests ignore Git failure. tests/real-git/debt-check.ts:48–59 compares the trusted target.

## Testing estimate

First measure Bun lint on the current checkout, then use the proposed migration and exercise the native gates and deliberate violations. For 6.1 use bun test ./skills/spec/tools/tests/claims-live.git.test.ts -t 'published status uses the initiating Codex' with a failing GitHub runner. Expect zero PR listings instead of two alongside unchanged visible status and refs. tests/managed-status.test.ts:60 stubs the board. Preserve tests/board-inputs.git.test.ts:213–242 ordinary PR discovery. Use an isolated copy for measurement instrumentation. Those Git suites already exceed 250 lines and their setup identities are locked. Keep board/load.ts (243 lines) below 250. Extend tests/board-local-work.git.test.ts:15, tests/spec-folders.test.ts:9, tests/run.test.ts:31 and tests/sessions-transcript.test.ts:10. No new Git setup needed.
