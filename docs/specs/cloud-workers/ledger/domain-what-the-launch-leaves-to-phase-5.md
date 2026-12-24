---
kind: domain
applies-to: [phase 5, 7]
created: 2026-12-24T08:12:00+00:00
---

# What the launch and the observer do already, and where phases 5 and 7 plug in

- **Silence shows, nobody acts on it.** `isQuiet` (`crew/rules/cloud-times.ts`) makes a worker "cannot be judged" after 45 minutes, counted to the last
  round that read its branch, never to now. So a night asleep is no silence. One that asked something or said "done" is never quiet.
- **A park never ends for the observer** until it gets the answer's number: `readPushed` in `crew/cloud-observer.ts` calls `readReport` without `answered`.
- **Messages have numbers.** `actions/message.ts` puts `Message <n>` in front, saves `cloud.lastNumber` and `message.number`, and `findSend` looks for `Spec-Ack`. After 45 minutes
  without one the message counts as lost. A number is never used again, also not after a send that Claude refused, so sending an *answer* once more with its own number has to be added. Only the same words
  may go out under the same number: the worker skips a number that it knows.
- **`crew message` reaches a cloud worker** already. Its answer still speaks of a "steered turn".
- **`crew give-up`** refuses a cloud worker that counts as running. The stop belongs there.
- **What wakes the wait:** `cloudNews` in the same rules. A new deadline (the five minutes of a stop) needs a line there, or nobody looks when it is over. The look
  keeps the commit that carrying went by (`LastLook.tips`), not the newest one there was.
- **Starting from a tick (move, phase 7):** `place` and `request` in `commands/crew/crew-workers.ts` choose by the row, so a `Choice` with `cloud: true` works. The
  tick has to ask what `cloudObjection` and `noCloudSetup` ask, and `stopPluginsWithoutCloud` before the row is saved.
- **`cloud: false` in a phase file** is read by nobody yet.
- **`crews.ts` is close to its cap.** Move `CloudRun` out of it when you add fields.
