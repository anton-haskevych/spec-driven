# Code Map — Workers Never Wait On Prompts

Load-bearing files this spec depends on or introduces.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/hooks/say-yes.ts` | answers Claude Code's question about a shell command | 1 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `hooks/hooks.json` | the plugin's Claude hooks | |
| `skills/spec/tools/tests/plugin-hooks-wiring.test.ts` | pins and runs those hooks | |

## External references

- https://code.claude.com/docs/en/permission-modes
- https://code.claude.com/docs/en/hooks#permissionrequest
