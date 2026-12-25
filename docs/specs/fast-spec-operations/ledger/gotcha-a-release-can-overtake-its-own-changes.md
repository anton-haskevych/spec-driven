---
kind: gotcha
applies-to: [phase 8, 10, 11, load-bearing]
created: 2026-12-23T12:38:44-08:00
---

# A claim that is released at once overtakes the session's own changes

Until phase 8 a tick was on the remote before its command returned. Now it can wait ten seconds or longer, while deleting a claim's ref is immediate. The other person would see a free phase whose tasks look undone, or miss its open question.

So whoever releases a claim, `claim release` or the release of ended sessions, gives it back only once that session's changes for the spec have left. If they can't, the claim stays. Changes that wait for a release hold don't count, because that hold keeps others out as well.

Until 2.108.1 the command itself waited, up to 25 seconds and several times, and closing took a minute. Now the sender keeps the order (`sync/give-back.ts`), and the person can leave.
