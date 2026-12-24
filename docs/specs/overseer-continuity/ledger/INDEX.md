# Ledger Index (layout v1)

One row per lesson with its `[applies-to]` scope. Use the shared spec ledger format.

## Gotchas
- `docs/specs/_ledger/gotcha-claude-marks-launch-prompts-as-human.md` — [general] — human in a Claude transcript includes our own launch prompts

## Principles
- `principle-a-message-stays-in-its-chat.md` — [phase 1+, load-bearing] — messages are read from their chat, one mark per chat

## Domain

## Decisions
- `decision-starts-after-fast-spec-operations.md` — [general, load-bearing] — all of this waits for all of that spec
- `decision-the-database-notes-every-overseer.md` — [phase 1+] — triggers on runs, also for older versions
- `decision-a-worker-knows-ids.md` — [phase 2+] — who has to be told is worked out, and a printed line proves nothing
- `decision-a-rotation-is-not-a-worker.md` — [phase 3+] — own table, shared start and recovery
- `decision-a-late-chat-stays-refused.md` — [phase 3+] — cancelled chats never take over, any other chat can

## Workarounds
