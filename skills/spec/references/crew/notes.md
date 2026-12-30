# Save what the user said

The steps for *Note what still counts* in the [common crew rules and commands](../../oversee-crew.md).

1. `crew overseer [--spec <spec>]` prints the messages nobody noted, each with its id. The one you just got is among them.
2. Write a file in your scratch or temp folder, never in the project and never as text on a command line:
   ```json
   { "keep": [
       { "saidIn": ["<message id>"], "words": "only for the weekly one", "meaning": "The new format is for the weekly report alone", "why": "the daily one has readers",
         "spec": "reports", "phase": "3", "forWorkers": true, "replaces": ["i4"] },
       { "kind": "promise", "words": "I tell you when phase 3 is live" } ],
     "end": ["i2"],
     "nothingToKeep": ["<message id>"] }
   ```
3. `crew note [--spec <spec>] --file <file>` → `Noted: i5, i6, i2 ended · Told: <title> · Send it yourself, line above: <title>`.

- **Every message shown is named**, in `saidIn` or under `nothingToKeep` ("what is running?", an answer that is on the board already). A note that skips one, or that a new message overtook, saves nothing and prints it. Add its id and run it again.
- **`words`** are copied from the message. Leave them out to keep the whole message. `meaning` is your one-line reading. `why` only when they said it.
- **`spec` and `phase`** say what it is about. Without them it is for the whole crew. A narrower instruction that replaces a wider one counts only in its own place.
- **`end`** is for what is done or taken back. A kept promise ends too.
- **It tells the workers it concerns.** Send each `→ SendMessage "<title>" …` line it prints at once, word for word: only you reach a Claude worker. `Reads it at the start` needs nothing. `Not told yet` names who still follows the older one and why, and the ticks try again.
- An instruction is no approval, and noting one grants nothing.

## A word to one worker

`crew message <id> "<text>" [--spec <spec>]` is for a word about the work at hand, once. It reaches a Codex worker. For a Claude worker that still has its session it prints the SendMessage line to use. `--resume` wakes a Codex worker that ended, in its own thread and folder, and a Claude worker only until a tick has closed it. After that launch the phase again with a `--note`. A cloud worker is written to as §8 says.
