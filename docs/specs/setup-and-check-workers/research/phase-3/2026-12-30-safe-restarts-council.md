# Phase 3: what the challenge changed (2026-12-30)

Three fresh readers: the whole use case, counting and stored state, the simulator and the words. All three found the design sound. Paths are under `skills/spec/tools/`.

## Adopted

| Change to the plan | Why, checked in the code |
|---|---|
| A crew that ends says the stop line too | `hasWorkForCrew` (`crew/completion.ts`) leaves out stopped phases, so the crew finished in the tick that would have stopped the phase, and picking never spoke |
| A try that ended with a question isn't counted | break, then question, was two tries, and `selectWork` refused the answered phase |
| A finished task must also be missing from the older tries | a woken worker keeps `madeAt` and drops `closing` (`crew/rules/slots.ts`) |
| `planWriteProblem` decides whether the plan can be read | files with only the banner keep their old boxes (`plan/banner.ts`) |
| Commits never count for setup and checks, also in files | the note in files is a commit (`plan/file-writer.ts`) |
| The brief line counts sessions that gave the phase back | `lastEnded` skips `released` |
| A finishing worker's stop has words of its own | it has no task left to finish |
| `worker.md` and `handoff.md` change too | `worker.md` wins over the page and allowed the test email outright. The note's shape would drop the outside change |
| The text names the answers of `phase note` that allow the change | a refusal begins with `note:` as well |
| Real functions under the simulator: `noteEdit`, `closeTask`, `workerNotes`, `foundOnBoard`, `closedWork` | with a note handed from fake to fake, losing it would change nothing |
| Three stories with a broken rule each | shows for good that the checks notice it |

## Not adopted

- **Keeping the crew open for a stopped setup phase**: open setup is no obligation of the crew (`tests/completion.test.ts`), and a run that never ends asks for more than one line does.
- **Counting code whose commits can't be read**: the outcome is about setup and checks, restarting code is harmless, and `tests/attempts.test.ts` pins today's count.
- **Comparing with the time of the latest answer**: the ended row knows already that it asked, so nothing else has to be passed to every reader of ended workers.

## Tried

Each of these was broken once in the product code, and the simulator failed: the question that isn't counted, two tries, unread commits, the line about an earlier worker, the note in the pack. Counting any done task is noticed by `attempts.test.ts` alone.

## The review of the result

Fixed: a question in a files plan (`## Needs you`) is no failed try either, `already says that` allows the change too, a worker that was stopped before its claim is nobody "before you", and a commit on the phase's branch is a sign that somebody was there.

Left: a session on another computer, or a person's own one, gets no brief. When the one before it made a change without a note, a commit or a tick, only the first look can find it. Asking each time nobody can tell would make every first worker ask.
