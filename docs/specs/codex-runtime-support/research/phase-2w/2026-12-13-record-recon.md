# Phase 2w · One scoped board request

Independent read-only Codex explorers fields_recon and sync_recon returned at 70d78954. Paths below start at skills/spec/tools.

## Seam

- runtime/codex/field-command.ts:25 and record-sync.ts:74 are standalone private callers. coordination-request.ts:97–102,207–217 dispatches card and linked PR sync with a distinct PR reader requirement. Public entry remains gated. Field-request.ts:35–55,77–110 binds a reply twice, including replay. board-end.ts:62–79 requires a reply for field cleanup.
- card-source-request.ts:21–47,55–80 omits metadata in the native request match. card-source-preview.ts:55–80,96–155 pins registration and version. The separate 4j e6d39f59 inserts idea dispatch at the head of cardRoute and runCardRequest, and a separate paired-cards reservation. Leave those insertion points available.
- pr-sync-request.ts:32–99,109–138 pins the linked document but asks again. paired-pr-sync.ts:54–64,162–192 and plan/pr-sync-send.ts:109–186 verify the final evidence. core/land-on-ref.ts:62–69 accepts a successful push. record/ref.ts:34–39 updates a local tracking ref.
- runtime/claude/active-field.ts:78–142 and active-card-source.ts:68–114 expose private preview and confirmation to proof callers. Preserve independent transcript and authority checks. Legacy ordinary commands and display have distinct writer protections. No paired Claude PR sync entry found.

## Reuse

Use plan/instruction.ts:14 to preserve operand boundaries. board-invocation.ts:87–94,189–217 already consumes an original instruction. Reuse board-publication.ts:52–99 and board-decision.ts:164–246 for exact field history, actor, current queue and lease. paired-export.ts:62–165 retains source queue bytes and selective reconciliation. tests/pr-status-command.ts:103–126,170–200 already checks passive managed reads.

## Testing estimate

Start with bun test skills/spec/tools/tests/record-plan-changes.git.test.ts -t 'linked PR status approve'. At tests/pr-status-command.ts:128 expect landed on the first runCoordinationRequest and one send, currently question. The same registration at lines 130–149 covers board-command-checks.ts:87–200 and question-coordination.ts:185. Reuse their file origin and external boundary recordings. Add drift, missing authority, uncertainty, exact source sync and negative scope cases. No live or mixed-host drivers.

Keep coordination-request.ts (247), board-end.ts (246), board-command-checks.ts (235) and question-coordination.ts near their current size or smaller. Legacy installed field and source cases exceed 250 lines. Keep binding I/O out of pure argument checks. Bun 1.4.4 supports existing hashing, strict comparisons and atomic receipt helpers.
