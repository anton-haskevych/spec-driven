---
date: 2026-12-25
wave: 1
lens: implementation
slug: session-boundaries
brief: product-brief.md
---

# Who wrote, who holds, and what the board can see

*Source of record. Keep this snapshot unchanged. Source paths below start at `skills/spec/tools/` on main at `6268289d`.*

## Verified

### Handoff and delayed writes

- In a disposable joined checkout, `phaseCommand` refused an empty clear, write and clear under Codex. The record stayed unchanged. Claude and the anonymous tree path worked. Mixed identity refused. The file writer lives separately at `plan/file-writer.ts:88`.
- `plan/record-writer.ts:70–77` gets a question label through `questions/who.ts:7–8` and a separate actor through `plan/record-send.ts:33–48`. A Codex crew key and the native ID disagree at `plan/ops/phase-state.ts:70`, before save at `plan/record-plan.ts:26–31`. Commit `5ea13643` removed the explicit board binding. `9c30362d` removed the remaining native fallback in the question helper. The phase reader at `plan/docs/phase-doc.ts:139,162` requires the native ID. Readers in 2.101.0, 2.108.2 and 2.108.3 agreed.
- A second failure survives correct attribution. With `tests/command-deps.ts:29` and the race hook in `tests/unsent-changes.test.ts:100–111`, a Claude clear at .100 seconds lost its first push to a replacement at .900. The retry deleted the replacement. At +1.100 it survived. Both queues drained. `commands/phase/note.ts:21` uses whole seconds via `core/schedule.ts:49–52`. The edit compares times alone. Check the final document, not just the command reply.
- A saved tick has an outer actor, session facts and an author inside its arguments. `plan/intents.ts:21–24` ignores the outer actor. `sync/sender-ports.ts:41–45,104–120` rebuilds the arguments before checking them, stamps facts separately and checks ownership against the outer actor. Synthetic disagreement passed `nextGroup` and reached its commit callback. No ordinary producer of this contradiction found. The old outbox and its check disappeared together in `5ea13643`. See [the original collision](../../codex-runtime-support/ledger/gotcha-session-host-collisions.md#L9).

### Ownership and recovery

- [The handover decision](../../fast-spec-operations/technical.md#L273) distinguishes a person's “continue” from “take it over”. In a fake two-machine `takeCommand` run, both apps asked on each of five fresh signals separately (claim, commit, tick, note, saved edits), allowed explicit override to reach admission and refused assigned workers. No takeover was performed. `commands/take-claim.ts:153–167` keeps unobservable local holders protected. Crew control is a separate decision.
- Only a session stamp differed. A card or a write on another spec changes it (`sessions/stamp.ts:63–72,97–114`). `context/last-sign.ts:44–58` treats that as phase work for a matching bare ID and machine. With a two-hour-old claim and unrelated one-minute-old stamp, Claude asked and Codex proceeded to admission. This was once [display wording](../../fast-spec-operations/research/phase-10/2026-12-23-10.1-recon.md#L9).
- `commands/context.ts:144` and `context/pick-up.ts:120–138,152–158` discard source and machine in self comparison. Matching IDs hid a remote report of three edited files. Copy offers are appended separately at lines 97–100. `sync/send-work.ts:101–104` uses a crew key for the saved copy.
- A disposable hub and fake remote exposed a more serious collision. A queued close on A followed by a refreshed claim on B with the same Codex ID removed B's claim. A different ID survived. `sync/give-back.ts:46–76` selects by token and phase before `claims/release.ts:11–23` checks the selected commit. `sessions/phase-folders.ts:130–136` also missed loss of the phase. Evidence is synthetic, with no live claims involved.

### Discovery and display

- `commands/display-board.ts:14–28` configures only Claude. Local registrations and claims require coverage at `board/load.ts:91–106` and `claims/read-stored-runtime.ts:44–48`. `runtime/read-sessions.ts:13–26` correctly reports a missing reader. It never opens a connection named by stored data. This says nothing about daemon health.
- With the busy, near and far fixtures at `tests/board-rank.test.ts:69–81`, a recent local Codex registration suppressed both stars and the known overlap name. Remote and expired registrations alone did not. `board/lanes.ts:99,181,206` withholds recommendations and `board/rank.ts:48–53` then skips overlap. Ordinary single-lane text omits the session warning at `board/render.ts:35–39`. JSON retains the footer.
- Crew selection did not change. `commands/crew/tick-ports.ts:22,62` uses a distinct input. `commands/crew/start-check.ts:155–165` may restore eligibility from inspected coordination evidence. An overlap explanation cannot confer that permission.
- A current claim on phase 2 and a stale title naming phase 1 yielded two different phases on one person's board. `board/observed-sessions.ts:10–23` prefers titles. `page/sessions.ts:13–22` filters through Claude alone. `board/session-docs.ts:16–35` can split a remote claim and registration on the unqualified path. Duplicate HTML rows remain unverified. `plan/revision/assignments.ts:55–57` labels a hub Codex claim Claude, while `plan/revision/preview.ts:135–137` protects the phase independently.
- Migration compares a native ID to a crew token at `old-files/claims-and-changes.ts:146–152`. The fixture at `tests/old-files/claims-and-changes.test.ts:298–313` reproduced false restart advice for a current Codex worker. Genuinely incompatible workers still need [restart](../../fast-spec-operations/ledger/decision-restart-instead-of-bridging.md#L9).

## Reuse

- Keep `sameSession`, `crewId` and `sameActor` in their existing roles (`runtime/identity.ts:15–26`, `sessions/session-doc.ts:39–49`). Ticks and tree imports already derive native authors from actors. A question answer represents a person or overseer. The [cloud launch identity](../../cloud-workers/ledger/decision-one-id-for-worker-and-claim.md#L9) stays stable.
- Reuse the saved-change markers at `record/confirmed.ts:48–83`, phase-specific field comparison precedent at `plan/ops/field.ts:32–38`, and scoped claim decoding at `claims/document.ts:29–58`. The legacy claim grammar is narrower than the crew key grammar.
- `claims/snapshot-status.ts:20–33` preserves unknown. Published status separately judges claims at `commands/origin-status-claims.ts:23–30`. Keep `commands/local-progress.ts:89` free of discovery.

## Neighbors

The installed `graph files` check on the change surface and the eight open matches' instructions yielded these relationships. No prerequisite or shared implementation was identified.

- Related: `workflow-context` owns instruction routing and its own recovery. Coordinate context edits. `fast-spec-operations` owns the existing handoff, hub and takeover contracts. `cloud-workers` owns cloud identity. `ship-completed-phases` owns release holds on claims and ticks.
- Related: `overseer-delivery` owns crew readiness and plan protection. `fast-reliable-crews` owns startup and status. `fast-reliable-commands` already delivered local reads. Preserve those callers. `fast-tests` is shared test infrastructure only, no dependency.
- Additional related work: `codex-runtime-support` established qualified sources. `one-board` changes card coverage. `cloud-worker-choice` owns provider selection. Neither cloud launch selection nor release wording in plan inspection belongs here. The finished board and handoff specs are historical precedents.

## Still open

Check mixed-version handling of delayed notes, recovery for contradictions, and where a stale session could still change another machine's work. Bound what a reader can establish about Desktop sessions before deciding which recommendations it can make.
