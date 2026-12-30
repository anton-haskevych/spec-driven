# Recon: phase 5a, all four tasks

Two explorers, one wave, checked against the code. Paths are relative to `skills/spec/tools/`.

## Seam

`plan revise --apply` → `commands/plan.ts` → `saveRevision` (`plan/revision/save.ts`) → `prepareRevision` (`preview.ts`) reads who works there (`readAssignments`, from origin when applying), refuses on `Cannot change assigned work`, and hands out `claims`. `saveBoard` pushes them with the board commit through `publish` (`publish/revision.ts`) → `pushTogether`, each lease expecting that no claim is there. So a live claim blocks twice: by the refusal and by the lease. `verify` (`authority.ts`) refuses on `warnings`.

With no targets and no documents `saveBoard` already takes `port.push`, one ref with `--no-verify`.

News: hook → `newsAtHook` → `newsOf` → `boardNow` → `newsFor`, then `markHeard` stores `now.heard` as JSON in `listeners.heard`, with no version. A revision is attributed to every phase whose document changed. The reviser hears nothing of its own change.

## Facts that shape the work

- `PhaseHeard` lacks title, outcome, kind, gate, shared files and reasons, and merges the three waits. `planChanges` knows waits, shared files and reasons, not the other four. `shapesOf` passes only what `PhaseHeard` has.
- A field missing in an old row reads like "there was none". Old and new versions can rewrite the same row in turn, and the old one drops what it doesn't know.
- A worker whose phase was retired hears "phase 7 removed". The reason isn't told.
- Cloud workers get no news. Only `crew message`, sent by hand, reaches them. Nothing prompts it when a plan changes, and an overseer who made the change is told nothing.
- A claim still compares the picked phase with the board, so a change before the claim refuses that start. A change after it is what news is for.
- `Hand off assigned phases first` is in `references/crew/dead-ends.md`, not in `one-spec.md` as the phase file says.

## Reuse

`display` of an assignment already says worker or claim, and local or cloud. `listeners` and `Now.words` give words behind digests. After the change these are unused: `claims/revision-claim.ts`, `claims` of `pushTogether`, the origin half of `readAssignments`, `claimsIfConnected`.

## Tests

First test: extend `plan-revision.test.ts` "a claim noted after the preview" so that apply lands and the claim ref is untouched. Fixture `revisionFixture` (`tests/revision-fixture.ts`), fake record and runner. Command `bun test ./skills/spec/tools/tests/plan-revision.test.ts`. It fails today with `Cannot change assigned work`.

Second: `news-rules.test.ts` for each new field and for a row without them, and the simulator's `Change` in `tests/simulator/listening-sessions.ts`, a fact in `what-concerns.ts` and a pattern in `news-lines.ts`.

These lose their premise and need rewriting: `plan-revision.test.ts:160-196`, `crew-plan-repair.test.ts:97`, `revision-review.test.ts:82-144`, `revision-hosts.test.ts:54-67`, `record-ref.git.test.ts:243` with `revision-transport.ts:72`, `assignment-display.test.ts:49`.

Sizes: `news-rules.ts` 217 lines of 250.
