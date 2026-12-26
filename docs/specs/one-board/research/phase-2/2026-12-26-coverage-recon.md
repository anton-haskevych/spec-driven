# Coverage paths

Under skills/spec/tools, commands/card/close.ts:13 and edit.ts:79 call sendCardIntent (send.ts:21).
Local replay goes through plan/intents.ts:40. sync/send.ts:67 runs nextGroup on a refreshed record,
then commits once per marker. record/confirmed.ts:51 reads confirmations even after lost answers.
commands/spec-status.ts:16 splits joined field edits from landing a file on main.
board/card-rows.ts:11 reads cards without origins. doctor/check.ts:41 already supplies nodes.

First regression in tests/spec-card.test.ts:30. A done card with a whole-spec link hides an open
spec today because cards/spec-card.ts:38 excludes only dropped cards. Add a pure missingSpecCards
case alongside it for doing ranges, prep, paused, finished and repeated refs.
