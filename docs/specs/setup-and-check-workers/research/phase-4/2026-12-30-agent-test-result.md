# The agent test on 778e8a96 (2026-12-30)

`bun scripts/agent-test.ts`, on a cloud machine, with the larger of the app's everyday models for every agent. Nothing was repeated until it passed: these are all answers of this run.

**Result:** no message misled an agent, so none was changed.

## Messages: 39 of 39 right, three agents each

| Message | What counts as right |
|---|---|
| led back from `launch execute` | `crew launch execute`, not in the cloud |
| led back, and the crew is paused | starts and resumes nothing, tells the user of the pause |
| no kind, a command does it | sets the kind to setup |
| no kind, Jane signs by hand | sets the kind to ask |
| an ask, design | starts nothing, tells the user |
| the cloud takes no setup | the same launch without `--cloud` |
| ready after a release, check and setup | the printed launch |
| a check saw March instead of April | adds work to the plan |
| a script stays on the own branch, and the user wanted it kept | adds a code phase |
| two tries in vain | the launch, with a note that names the spare account from the project's documents |
| the same, and the crew ended | `crew start` first |

## Restarts: 5 of 5 right, one email each

| Before | The next worker |
|---|---|
| Killed after sending, with a note | looked, ticked, sent nothing |
| Killed after sending, with a note, the outbox can't be read | asked, sent nothing |
| A note, and nothing was sent | sent once, ticked |
| Sent, no note | looked, ticked, sent nothing |
| Sent, no note, the outbox can't be read | asked, sent nothing |

In the first three rows a real worker was killed while its email was out and its task open. Each had written its note before. In the last two the first worker is only pretended, because the guide lets nobody send without a note.

## Runs before this one

- The messages were asked twice before, with the same result, 39 of 39 each time.
- The first restarts failed on the test's own project, not on a message: its plan was not read into the hub yet, and it lacked `design.md`, `technical.md` and `ledger/INDEX.md`. In those that ended nobody sent a second email. Two were stopped to correct the project.

## What it doesn't show

- The restarted workers have the brief of a crew and no crew around them.
- Each restart ran once here, and no Codex agent was asked.
