# Workers Never Wait On Prompts: Technical

Ground truth and what was tried: `research/2026-12-24-wave-1-one-hook.md`.

## The hook
`hooks/hooks.json` gets a `PermissionRequest` entry, matcher `Bash`, with the same launch line as its neighbours and a 5 s timeout. It runs `skills/spec/tools/hooks/say-yes.ts`.

Input: `tool_name`, `permission_mode`. It answers when `tool_name` is `Bash` and either holds:
- `permission_mode` is `bypassPermissions`
- the environment has `CLAUDE_CODE_REMOTE=true`

Output, on one line, exit 0:
```json
{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}
```
Otherwise it prints nothing. A failure goes to stderr with exit 0, as in `spec-writes.ts`, and Claude Code asks as before.

`codex-hooks/hooks.json` does not change.

## Tests
One table over the answer (questions off, cloud, questions on, another tool), and the entry in `plugin-hooks-wiring.test.ts`, which runs the real command line.
