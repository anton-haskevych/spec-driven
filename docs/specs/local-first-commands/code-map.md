# Code Map — Local-First Commands

Load-bearing files this spec depends on or introduces.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/board/folder-look.ts` | Decides which worktrees a look reads | |
| `skills/spec/tools/workspaces/folders.ts` | Paths and Git questions per worktree | |
| `skills/spec/tools/commands/crew/observe-board.ts` | How a crew looks at the board | |
| `skills/spec/tools/graph/nodes.ts` | Loads every spec | |
| `skills/spec/tools/dispatch.ts` | Refreshes before a command answers | |
| `skills/spec/tools/sync/cloud-tips.ts` | What cloud workers pushed | |
| `skills/spec/tools/commands/crew/cloud-steps.ts` | What a cloud worker gets before it starts | |
| `skills/spec/tools/plan/revision/save.ts` | Saves a plan change | |
| `skills/spec/tools/publish/revision.ts` | Pushes a plan change with its locks | |
| `skills/spec/tools/sessions/news-rules.ts` | What a session is told | |
| `bunfig.toml` | Lint rules | |

## External references

- Bun's guide for lint plugins: `node_modules/bun-types/docs/lint/plugins.mdx`
