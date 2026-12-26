# 6. Pause, resume, rotate

Use the [common crew rules and commands](../../oversee-crew.md) throughout. On Codex use [native waits and rotation](../../native-entry.md#ordinary-crew).

**"Time to pause"** → `crew pause [--spec <spec>]`. Nothing new starts, workers go on to their handoff, babysitters and questions stay. Send `Hand off now` only when they want it to stop soon. Ticks and waits go on and close whoever ends.

**"Resume"** → `crew resume [--spec <spec>]`, then a tick. Unfinished phases start again in their folders. A pause ends only on the user's word, also after a takeover.

**Hand the crew to somebody** → `crew handoff [--spec <spec>]`. It pauses the crew and leaves it without an overseer. Then stop. The successor runs `crew start`, and `crew resume` when the user wants it to go on.

**Rotate: the crew goes on in a fresh chat.** One command, for three cases: a `spec-driven context:` line says it is time (at 650K tokens, or 32K before the end of a smaller window), this conversation was summarized, or the user wants a fresh chat. Finish the decision you are on first. The paused crew moves too:

1. A summary of earlier turns is there? Don't act on it. Read `crew overseer` first.
2. Note what the user said that still counts (*Note what still counts after this turn*). Their request for a fresh chat goes under `nothingToKeep`, or the next chat reads it as still to do. A question you asked in this chat only: save it with `crew ask`.
3. `crew rotate [--spec <spec>]` in background Bash. It starts the next overseer with the permissions of this chat, in the background, and waits until that one has taken the crew over. Workers, a pause, the number for the cloud and routine scheduling stay as they are.
4. **Until it ends you run the crew** as before: ticks, waits, answers, also `crew pause`. Never `crew handoff` meanwhile, which would leave the new chat without the crew.
5. Read its last lines:
   - `<Spec> crew: moved to a new chat, …` → tell the user that line and stop. It names the tab that opened, or the line that opens the chat. No push notification for a move that worked. Your `crew wait` ends then too, with `another session took this crew over`. Don't report that one.
   - `I'm still running the … crew` → you go on, with what `crew overseer` prints and not with a summary. Tell the user the reason, and the `claude attach` line when it names one: the new chat stopped at a question that only they can answer. Try again when it is out of the way, or when the `spec-driven context:` line comes again, an hour later at the earliest. Did it fail after this conversation was summarized: one push notification with the reason, once.
   - It names somebody else who took the crew over → stop and say so.

The same command again is safe at any time. It goes on with a move that was interrupted, clears one away that is older than 10 minutes, and says where the crew is after a move. Never start the next overseer in another way, and never stop its chat yourself.
