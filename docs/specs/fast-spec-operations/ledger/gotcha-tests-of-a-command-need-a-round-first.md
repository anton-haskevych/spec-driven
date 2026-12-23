---
kind: gotcha
applies-to: [phase 7+]
created: 2026-12-23T06:44:56-08:00
---

# A test that calls a command itself needs a round first

The dispatcher asks the remote, not the command. A test that calls `contextPack` or `listCommand` directly reads what the clone last fetched and sees `Board: local copy`. Call `roundFor(dir, now)` from `tests/after-round.ts` before it.

Two more traps there. A write stamps the hub with the real time (`landed` in `record/ref.ts`), so a test with a fixed earlier clock finds the board always fresh. And `git remote set-url` changes which project the hub sees. To cut a clone off, move the origin's folder away.

Since phase 8 a command only saves its change. `tests/command-deps.ts` sends it in the same process (`tests/send-here.ts`), and a fake record does it through `fakeChanges`. Three more traps there. All files of one `bun test` run share one hub and `gitStub` has one origin, so take saved changes back with `clearUnsent`. After a round that failed the remote is asked again only a minute later, so pass `sendHere` a later clock. And deps written by hand without `seams.startSender` never send.

Learned when all real Git tests were moved to the hub (December 23):

- A claim that is only in the hub is gone after the next round, because the remote doesn't have it. Push it first (`pushClaim`), then `holdInHub` with that commit, as `release-repo.ts` does.
- A Codex session's claim needs a real id, `codex-<uuid>`. Any other one is read as a Claude session.
- What a wait or a round saves by itself has no sender in a test, and keeps the turn as "starting". `sendHere` gives that turn back, so call it after such a command.
- The hub stamps with the real time. A fixture with a fixed date gets "the stored session is newer" as soon as that date has passed.
