# Code map for overseer continuity

Record the files future maintainers need as each phase lands.

## Introduced by this spec

| File | Role | Phase |
| --- | --- | --- |
| `crew/crew-actions.ts` | What each crew command does, as data | 1 |
| `crew/rules/instructions.ts` | What applies to whom | 1 |
| `crew/rules/noting.ts` | Which messages are open, what a note must name, how far a mark moves | 1 |
| `crew/overseer/instruction-store.ts` | Instructions, chats and marks in the hub | 1 |
| `crew/overseer/note-file.ts` | The file of `crew note`, checked | 1 |
| `crew/overseer/read-chats.ts` | Every chat of a crew, read through `ChatOf` | 1 |
| `crew/overseer/briefing.ts` | Instructions and open messages as text | 1 |
| `commands/crew/note.ts`, `commands/crew/instructions.ts` | The two commands | 1 |
| `runtime/overseer-chat.ts`, `runtime/claude/overseer-chat.ts`, `runtime/codex/overseer-chat.ts` | What a person typed, per app | 1 |
| `crew/overseer/worker-instructions.ts` | What counts for one worker, and what it doesn't know yet | 2 |
| `crew/actions/tell-instructions.ts` | Tells a worker that hears its overseer at work, once | 2 |
| `crew/rules/writing-to-cloud.ts` | Why nobody writes to a cloud worker now | 2 |
| `commands/crew/tell-workers.ts` | Tells everybody a change concerns, and says who was told | 2 |

Paths start at `skills/spec/tools/`.

## Existing files touched

| File | Why we care | Ledger |
| --- | --- | --- |
| `hub/schema.ts` | Triggers on `runs` write `run_overseers`. 19 adds `workers.known_instructions` | `decision-the-database-notes-every-overseer.md` |
| `commands/crew/show-crew.ts` | `crew overseer` prints the briefing | |
| `commands/crew/saved-work.ts` | The board work of a crew, was `transfer-context.ts` | |
| `commands/crew/worker-hosts.ts` | Chooses the chat reader by the app of the session | |

## External references

- [Claude Code hooks](https://code.claude.com/docs/en/hooks)
- [Codex App Server](https://developers.openai.com/codex/app-server/)
