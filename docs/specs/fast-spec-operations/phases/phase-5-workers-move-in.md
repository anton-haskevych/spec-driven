# Phase 5 — Workers and slots move into the hub

**Goal:** Runs, workers, slots and the queue live only in the hub.

**Outcome:** crews stop getting stuck on old notes, locks and half-finished launches, and specs no longer block each other's launches. Highest risk of the spec: restart all sessions after this release.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `crew/crew-store.ts`, `crew/run-notes.ts`, `crew/move/`, `crew/rules/entering.ts`, `crew/actions/tick.ts`, `crew/worker-ports.ts`, `crew/read-workers.ts`
- `crew/*`, `commands/crew/*`, `commands/{claim,launch,trees,context}.ts`, `context/worker-startup.ts`, `trees/prune-guard.ts`, `plan/revision/assignments.ts`, `runtime/codex/{ordinary-crew,ordinary-work}.ts`
- `skills/spec/oversee-crew.md`, `crew-brief.md`

## Implementation guidance

Done: every command works on the rows, on both hosts, and the first one that changes something moves the old files. `research/phase-5/` has the plans, what each test protects and the council's decisions.

Deleted: the run files, reservations, receipts, grants and locks with their tests, and `knip` is green again. Tests of rules that still run call the rule (`tests/crew-choices.ts`) or a crew on rows (`tests/crew-in-hub.ts`, `tests/release-crew.ts` on real Git).

**Left, in this order.** Nothing is released before the last step.

1. **5.7** `oversee-crew.md`, `crew-brief.md`, and the `crew` part of `SKILL.md`, `native-entry.md` and `capabilities.md`: no `Controller:` line, no `--controller`, no `--from`, no run file, reservation or receipt. `handoff.md` can drop `--continue`, which `claim release` accepts and ignores. `crew overseer` names workers that ended while nobody looked. Then "Where state lives" in `AGENTS.md`, which still names crew runs and worker reservations in `spec-board/`.
2. `verify`, and the real commands once with a fake Claude (`ledger/gotcha-run-the-real-commands-once-with-a-fake-claude.md`).

**Rules the commands follow.**

- A crew's worker keeps its row when it releases its claim, and `close` ends it. Only a person's session gives its place back.
- A tab keeps its place for ten minutes also when no terminal could be opened, because the user opens it by hand then.
- `ownershipCheck` refuses every write of a session whose row ended. A worker resumed by hand would hear that before `enter` can give it its place back (5.11), so `dispatchWithCrews` looks at the host first.
- Whoever releases the claim of an ended session takes `holdForRelease` (`crew/crew-store.ts`) first and gives it back after. A session that releases its own claim needs none.
- An overseer is known by its session. `--controller` is accepted and ignored, because a resumed overseer may have the old text in its conversation.
- A tick has no lock. "Has a worker already" is quiet.
- A crew's own tick reports what became of its workers, also when another crew's tick closed them: the rows that left since its overseer last looked (`run_notes.told`).
- `crew start` needs no observation first. `--replace <overseer>` is the user's word, an overseer that ended is replaced without it, an idle one is not. `--from` is ignored and no `Controller:` line is printed.

The coordinator keeps its job but holds its turn in the hub. Any version may take over, and every command works without it. A running crew with an overseer has automatic starts, there is no flag for it.

`overseer-continuity` waits for this whole spec (`ledger/decision-order-with-overseer-continuity.md`). It gets a new `runs.id` for every start and `finished_at`.

## Phase-local notes

- The Codex entry finds its row by `thread` while it is `uncertain`, which replaces its wait for a receipt.
- *Continue phase* and *Stood down* follow from the last worker of a phase. *Handled changes*, *Scheduling decisions* and *Inspected plan* are `run_notes.seen`, `told` and `plan`.
- Commands that only read skip the gate (`observation` in `legacy-writer.ts`). In a clone that wasn't moved they have to say so.
- `crew-members.json` goes here, so `clones` holds every known clone first. Phase 8 needs that list.
- Claims, the queue of unsent changes and the writer lease still live in files until phase 8. Commands that write them pass the version gate already.
- Update "Where state lives" in `AGENTS.md`.
- `hub/schema.ts` is at 3. No release has it yet, so its tables can still change without a migration.
- PR C's release note: running crews finish first, then all sessions restart.
