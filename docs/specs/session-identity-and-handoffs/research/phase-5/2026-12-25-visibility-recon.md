# Phase 5 visibility recon

Paths start at `skills/spec/tools/`, e0b5bffa.

## The seam

- `commands/board.ts:34–53` and `commands/list.ts:44` use `commands/display-board.ts:17–29`. Only Claude participates. `board/load.ts:91–106` already skips readers locally. `claims/read-stored-runtime.ts:38–46` passes required sources into `runtime/read-sessions.ts:13–55`. A complete scan with missing Desktop evidence escapes `board/observed.ts:21–35`.
- `board/runtime-board.ts:10–17` attributes before filtering. `board/runtime-attribution.ts:20–24` and `board/runtime-joins.ts:31–46` scope by worktree. `board/observed-sessions.ts:10–33` then trusts the title and loses registration-only reports. `board/session-docs.ts:22–36` assumes bare IDs mean Claude. `board/person-work.ts:15–27` separates claims and sessions.
- `board/lanes.ts:55–66,99–101` shares ranking with crew selection. `board/rank.ts:48–54` skips overlap once unsafe. `board/render.ts:35–39,88–101` drops ordinary lane warnings and prints a single placement reason. `commands/crew/start-check.ts:155–170` can admit a coordinated launch.
- `commands/crew.ts:20–25`, `commands/page.ts:47–48,69–72` and `page/serve.ts:56–67` load legacy inputs. `page/sessions.ts:13–44` derives activity from age. `page/marks.ts:69–84` prints now for a sub-minute report. `plan/revision/assignments.ts:25–57` labels hub claims Claude. `plan/revision/view.ts:111` prints all labels.

## Reuse

Use `runtime/codex/scan.ts:24–52` with validated daemon discovery, preserving partial snapshots. `sessions/list.ts:38` defines recent. `page/model.ts:168` takes explicit sessions. `claims/document.ts:54–59` decodes stored IDs. Keep both versions for `plan/revision/preview.ts:135–147`.

## Testing estimate

First extend `tests/board-runtime-views.test.ts:30–46` with complete empty coverage and a recent local Codex report. Run `bun test ./skills/spec/tools/tests/board-runtime-views.test.ts`. Expect a missing warning and a spurious star. Control for 24 hours, remote host, scoped observation and independent claim. Reuse typed RPCs from `tests/runtime-codex-scan.test.ts:18–29` and busy/near/far from `tests/board-rank.test.ts:69–91`. Inject one display read for page and crew. Keep RPC, Git and clock access outside projections. Split board/model.ts (264 lines) first. Avoid growing tests/plan-revision.test.ts (253 lines).
