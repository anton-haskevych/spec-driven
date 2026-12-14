# Phase 4e · Capture through prep · 2026-12-12

Rank 29/36, group I, base db6e9481, 4a checked. One phase-exec wave. Independent read-only Codex explorers idea_seam (workflow and authority) and fixtures (tests and runtime tools) returned without executing tests. I checked their source references. Paths below start at skills/spec/tools.

## Seam

- ../idea.md:10–73 and ../prep.md:42,102–111,149–155 require duplicate search, original words, resolution or coverage, one prep session and a separate decision. cards/backlog-card.ts:13–49 builds the import quote from the body and rejects a second import at the tip. cards/cover.ts:25–34 preserves existing coverage. No new board writer.
- runtime/codex/invocation.ts:76–98 preserves the request. idea-request.ts:97–123,165–229 validates overlap and consumes capture or confirms the saved idea. author-review-cycle.ts:45–71 requires the resulting receipt. planning-entry.ts:70–110,139–174 verifies a selection, writes the brief and returns the research question. Receipt validation at idea-request.ts:47–54 reads a pin. Restoring the exact captured revision after a promotion can make that pin usable again.
- planning-entry-local.ts:68–117 already captures, patches and moves the file, transferring schedule. backlog/items.ts:42 trims what core/frontmatter.ts:10–19 preserved. Both the card intent and promoted brief lose indentation and trailing spaces. core/frontmatter-patch.ts:24–31 retains the archived body.

## Reuse

Keep planningRefusal in runtime/planning.ts:35–52 for both repositories. Reuse planning-entry-native.ts:18–76 for same-author selection, serializePilotWrite at planning-entry.ts:108, commitPlanningFiles at planning-entry-local.ts:163–203 for staged verification and compare-and-swap, and claims/atomic-file.ts:8–21 for exclusive local state. Keep unknown participation blocked. No command dispatch, deployment or board changes.

## Test estimate

First run bun run test:fast ./skills/spec/tools/backlog/promotion.test.ts. Use tests/tree.ts:16–30, tests/codex-planning-fixture.ts:12–55 and ideaEdit. Expect an exact indented multiline request with trailing spaces between the brief heading and its final newline. Current trim should fail. Check close, drop, card import and empty bodies too.

tests/planning-entry-cases.ts:49–83 gives typed injected turns but its cycle at :92–105 skips strict capture. Positive strict proof needs a disposable receipt and endpoint. tests/git-repo.ts:80–103 pushes during setup. Use fresh push-free fixture pairs, local Git only and recorded host replies. No mixed Git registration or existing idea CLI helpers. tests/real-git-allowlist.test.ts:32–74 checks transitive imports. planning-entry.ts is 215 lines, planning-entry.test.ts 244. Keep new cases separate. No unresolved recon question needs another wave.
