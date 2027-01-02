# Phase 6a preflight — gather first (2027-01-01)

Paths relative to `skills/spec/tools/`. Seam: the recon note beside this file.

## Findings that change the plan

1. **"Compare with main's tip in the hub" can't be a plain comparison.** The hub is normally behind the pin (`sync/tips.ts:27`, `commands/spec-status.ts:30` has just pushed main). It would refuse every time. It moved when the hub's tip is neither the one it had when we began nor the one we read.
2. **The coverage may not simply refuse when main moved.** Today its retry reads main again and lands. In the sender nobody tries again (`sync/send.ts:83-85`), so a reopened spec would stay without a card for up to an hour. It gathers again, because what it read has changed.
3. **A late refusal of upkeep holds its lease for an hour** (`plan/board-upkeep.ts:58-63`, `plan/upkeep-main.ts:28`). More tries will end that way than today. A refused write reports only its reason, so the lease goes back.
4. **Main is read, then the folders are scanned for seconds.** Today a second pin stands behind the scan (`plan/board-upkeep.ts:62`). Keep it, once, before the first try.
5. Is reading this computer's claims enough? Read all claims the hub knows (`claimsOf`): unsent ones and those of other computers come with the same query. A stale one delays a move and harms nothing.

## Canon against the two writers

- SRP: gathering (Git, network) and choosing (pure, on a view) change for different reasons. Today one closure does both. Choosing already has its home in `upkeep-choices.ts`.
- One home: "has anything been heard since" is the same question in both writers, and `--finish` gets it in a later phase. One small reader of the hub, `plan/heard-since.ts`.
- House idiom: a plan is synchronous and takes facts (`RecordPlan`). `PreparedPlan` and `Interrupted` as an answer of a plan go.
- Errors: unreadable claims hold every plan, as today. An unreadable main tip counts as not moved: we block only on what we saw.
- Pass D skipped: no domain entity changes.

## Guards

- `lint/exceptions.json` counts must be exact. Expected unchanged: upkeep 4, holders 3, coverage 1.
- The type refuses an async plan. It doesn't stop a synchronous Git call in a plan. That is phase 8's.

## Amendments (the plan)

1. `plan/heard-since.ts`: `hearSince(git)` finds the project and remembers the hub's main tip. `mainMoved(read)` and `claimed()` read the hub and start no Git.
2. `boardUpkeep`: hear, pin main and read documents, settings, `heldPlans`, pin once more. Then a synchronous plan: `authorized()`, held plus what is claimed now, choices, batch. With something to write it refuses when main moved or the lease is gone.
3. A refused write returns only the problem.
4. `coverPublishedSpec`: hear, pin, documents, settings, then a synchronous plan on them. When main moved between tries it gathers again, once. Moved again: it says unconfirmed.
5. `record/write.ts`: `PreparedPlan` and `Prepared` go, `planEdit` is synchronous.
6. `fileEdits` and its `heldPlans` stay as they are.
7. Tests: as in the recon note. One more for the coverage: lost races read main once, and a main that moved meanwhile is read again.

## Defaults applied

All claims the hub knows, not only this computer's · one file for both questions to the hub · unreadable main tip counts as not moved.

## Forks for you

None.
