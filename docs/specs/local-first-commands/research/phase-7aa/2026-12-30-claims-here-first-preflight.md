# Phase 7aa preflight (2026-12-30)

## Findings that change the plan

- The phase names `settle-attempts.ts` and `claim-attempts.ts` as the place for the work. Neither can hold an unsent claim: older senders on the same hub forget it after two minutes (`sync/settle-attempts.ts:32`). It needs a table that they don't know.
- Marking an unsent row in `claims` is out for the same reason (`claims/claim-store.ts:55`): an older round deletes it and tells everybody that the phase is free.
- "Giving back" is mostly built (`sync/give-back.ts`). `claim release` only has to take that path always.
- The checks before a start read origin (`plan/release-request.ts:68`). A take has to ask what the hub knows, and the sender repeats the check of the release on origin once the claim is there.

## The plan

1. **Table `unsent_claims`**, one row per phase: the claim's text, session, person, machine, folder, branch, when it was taken, `over` and `tried_at`. `over` lists whom it replaced (session, machine, taken at). No commit id: the sender makes the commit in its own clone.
2. **View `claims_now`**: unsent rows, and the rows of `claims` for all other phases. Everybody who asks "who has this phase" reads it. Only what mirrors origin reads `claims`. `ClaimRow` gets `unsent: true`.
3. **Take** (`takeHereFirst` in a store of its own): one hub transaction. It refuses when the phase has another holder than the command saw, or when a cloud start is claiming it now. `claimForWorker` refuses in turn when an unsent claim is there. Then the sender starts.
4. **A pure rule** says what a claim that origin has means for ours: `mine`, `free`, `replace` (somebody in `over`, or an old marker of a revision) or `theirs`.
5. **`sync/send-claims.ts`**, first in the sender's loop. It notes `tried_at`, pushes with the lease of the rule, and asks origin when the answer is anything but "pushed". After a push without an answer it looks first and pushes again only two minutes later, so a late push never brings back a claim that was given back meanwhile. Once the claim is there it asks `mayKeep`. Then the row moves to `claims`.
6. **Lost**: the row goes, and origin's claim shows. The session hears it from the news. A crew's overseer gets a line with `keepUnsaid`. When a release came first, the claim is taken back and the session gets the reason as news (`claim-lost`).
7. **Give back**: a claim that was never tried and replaced nobody is deleted in the hub. Every other one gets a closing, waits until its claim is sent, and goes back in the order that exists.
8. **Cloud**: `claimForWorker` and `takeOnRemote` stay as they are.
9. **Release and final PR** also count the unsent claims of this computer (`readWriters`, `finalPrWorker`).
10. **The branch** no longer leaves with the claim. It leaves with the first turn that ends with commits (`sync/send-work.ts`). The warnings about a merged PR or one in review stay.
11. Older versions don't see an unsent claim. If one takes the phase in these seconds, it reaches origin first and keeps it.

## Against the house rules

- Rules without I/O go into `*-rules.ts`. Item 4 is `claims/unsent-rules.ts`.
- `sync/` imports no `commands/`. `keepUnsaid` is in `crew/`, which it may import.
- `hub/schema.ts` is over the size cap. The three claim tables and the view go to `hub/claim-tables.ts` first.
- Guard: `one-way-out.test.ts` compares `needs` with `waitFirst`, so the exceptions have to shrink with the code.

## Defaults applied

- A phase given back while its commits are still being sent stays closed to the next session here until they are on origin, as today.
- `claim take --continue` on somebody else's phase still asks origin when they last showed life.
- Crews release the claims of ended sessions live, as today. An unsent one gets a closing.

## Forks for you

None.
