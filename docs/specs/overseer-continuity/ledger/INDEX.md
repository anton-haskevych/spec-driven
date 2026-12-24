# Ledger Index (layout v1)

One row per lesson with its `[applies-to]` scope. Use the shared spec ledger format.

## Gotchas
- `docs/specs/_ledger/gotcha-claude-marks-launch-prompts-as-human.md` — [general] — human in a Claude transcript includes our own launch prompts
- `docs/specs/_ledger/gotcha-claude-prompt-hook-fires-for-everybody.md` — [general] — Claude's prompt hook fires for notifications and other sessions too
- `docs/specs/_ledger/gotcha-claude-drops-skill-hooks-when-a-chat-is-reopened.md` — [general] — a skill's hooks are gone once a chat is reopened
- `docs/specs/_ledger/gotcha-claude-background-chat-has-no-terminal.md` — [general] — a background chat has no TERM_PROGRAM
- `docs/specs/_ledger/gotcha-a-codex-thread-has-one-writer.md` — [general] — Only the server that has a Codex thread loaded can write to it

## Principles
- `principle-a-message-stays-in-its-chat.md` — [phase 1+, load-bearing] — messages are read from their chat, one mark per chat

## Domain

## Decisions
- `decision-starts-after-fast-spec-operations.md` — [general, load-bearing] — all of this waits for all of that spec
- `decision-the-database-notes-every-overseer.md` — [phase 1+] — triggers on runs, also for older versions
- `decision-a-worker-knows-ids.md` — [phase 2+] — who has to be told is worked out, and a printed line proves nothing
- `decision-a-rotation-is-not-a-worker.md` — [phase 3+] — own table, shared start and recovery
- `decision-a-late-chat-stays-refused.md` — [phase 3+] — cancelled chats never take over, any other chat can
- `decision-a-message-elsewhere-belongs-to-the-crew.md` — [phase 4, phase 5+] — one line with the crew, no event for a session
- `decision-codex-starts-the-next-chat-where-the-old-one-lives.md` — [phase 4, phase 5a] — one server owns a thread, only full access moves

## Workarounds
