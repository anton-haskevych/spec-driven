# Phase 2 scoped reads, 2026-12-27

## The seam

Paths start at `skills/spec/tools/`. Named join resolves main in commands/join.ts:61–78,83–101 before any writes. The second preview caller, commands/crew/spec-branch.ts:78, also knows landed PR heads. plan/join-copies.ts:12–31 scans every spec, takes the first disk match and can rescan it. plan/join.ts:62–87 and plan/join-tasks.ts:23–43 merge entire copies, including old completions. plan/file-obligations.ts:45–55,76–86 then checks each original copy. The branch point matters to both.

commands/join-tidy.ts:31–45,59–72 finds holders before the edit set. plan/tidy-holders.ts:35–76 first scans all work then repeats scoped reads. plan/upkeep-holders.ts:12–23 still needs the full scan.

## Reuse

Use workspaces/list.ts:20–25 with the prunable exclusion in workspaces/scan.ts:43–48. Preserve the literal NUL-delimited reads in plan/tidy-holders.ts:56–62 and both root forms in core/spec-folders.ts:19–60. Disk markers miss deletions. core/spec-docs.ts:30–45 distinguishes repository prefix and project path. mainline/committed-files.ts:33–49 validates blobs but normally lists the entire tree. Keep plan/tidy.ts:18–20 and plan/join-snapshot.ts:35–68 for planning and verification.

## Testing estimate

Run `bun test ./skills/spec/tools/tests/join-command.git.test.ts -t 'a tick made|complete joined'`. Extend the isolated Git fixtures at lines 70 and 156. Observe both runners, reject wide status in an unrelated folder and check main's reopened Alpha stays open while a merged copy supplies a new Beta tick and evidence. Expect broad status and stale completion today. A second tidy must skip all holder scans and branch fetches. Existing local and remote protection coverage lives in tests/join-tidy.git.test.ts:124–144. Extract fixture setup from the 248-line caller file. Keep task comparison separate from Git.
