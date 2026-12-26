---
date: 2026-12-25
wave: 3
lens: craft
slug: shared-cases
brief: product-brief.md
---

# Where the code and its proofs belong

*Source of record. Keep this snapshot unchanged. Paths start at `skills/spec/tools/` on main at `6268289d`.*

## Names and placement

| Responsibility | Existing home and precedent | Boundary |
| --- | --- | --- |
| Identify the author | `plan/record-send.ts:33–48` builds the actor. `plan/record-tick.ts:29–36` derives the native field. `sessions/session-doc.ts:39–49` names actor comparison. | Pass the actor to authoring code. Keep missing, invalid and known writers distinct. Store fields keep their historical names. |
| Detect a changed note | `plan/ops/phase-state.ts:68–83` owns the edit. `plan/ops/field.ts:29–38` calls the observed value `expected`. `plan/plan-intents.ts:85–100` checks its saved shape. | A pure edit can compare the prior note, including provenance, without reading a clock or Git. A task change alone need not invalidate it. |
| Validate saved changes | `record/unsent.ts:12–30` defines the saved envelope, `record/next-group.ts:16–32` the injected planners, `plan/intents.ts:10–25` the command-specific checks. | The original arguments, envelope and stamp must be available together before transformations. Retain the distinction between direct joins and replayable writes. |
| Compare holders | `claims/claim-row.ts:5–24`, `claims/on-this-computer.ts:21` and `claims/take-claim.ts:37–38` know the token and machine. `sessions/session-doc.ts:39` compares host names without case. | An actor, a holder and a person answer different questions. Remote registration matching also requires the right person and spec. |
| Read sessions | `runtime/read-sessions.ts:7–26` defines the reader. `runtime/claude/sessions.ts:6–20` is the source-bound exemplar. `runtime/codex/scan.ts:30–52` preserves partial results. | If a dedicated Codex reader is needed, its existing family is `runtime/codex/sessions.ts`, also the historical name before `9c30362d`. Wire via the permitted host entry at `commands/crew/worker-hosts.ts:8–10,34`. No adapter import from the board. |
| Explain the result | `board/model.ts:73–94,146–176`, `board/observed-sessions.ts:10–24`, `board/render.ts:25–39,86–101`, `page/marks.ts:73–84`. | Keep plain display evidence separate from crew-only coordination. A registration can show last activity without declaring the session live. |

No standalone service or new command is needed. If agreement checks outgrow the existing planner, the precedent for a small pure file is `record/intent-actor.ts` before `5ea13643`. Its old caller and outbox dependencies have been removed. A new cross-version test, if needed, belongs at `tests/hub-note-writer.test.ts` beside `tests/hub-cloud-writer.test.ts:12–38`. Keep all other cases beside the existing behavior.

## Fixtures and cost

| Observable result | Reuse or extend | What the existing fixture misses |
| --- | --- | --- |
| Handoff and retry | Extend `tests/note-attribution.test.ts:30–52` with `joinedCheckout`, `phaseDeps`, `phaseDoc` and `sessionDoc`. Use the push race from `tests/unsent-changes.test.ts:100–111`. | Hand-built matching IDs skip the conversion. Inspect the surviving note, actor, stamp, marker and number of sends. Include an unrelated task change and a new author writing identical words. Keep `tests/phase-note.test.ts:35–67` for files. |
| Save, display, retry and migration | Reuse `tests/fake-record.ts:90–112`, `tests/old-files/claims-and-changes.test.ts:95–110,122–150,298–313` and `tests/hub-open.test.ts:26–34`. Exercise production `sendPlanning` with a recording branch port. | The fake uses local planning. An older sender paused before delivery is the missing compatibility case. Assert no side effect on contradiction and retain the full recoverable edit. |
| Losing or returning work | Extend `tests/give-back.test.ts:24–52,117–129`, `tests/lost-phase.test.ts:16–58`, `tests/send-work.test.ts:17–31`, `tests/news-rules.test.ts` and `tests/simulator/two-people.test.ts:170–179,307–326` where each owns a different outcome. | The give-back helper deletes queued rows without replay. The simulator at `tests/simulator/persons-computer.ts:112` uses a native ID where production uses the crew key. Assert the successor retains the exact claim and the old folder's copy remains available. |
| Personal or assigned continuation | Use `tests/crew-in-hub.ts:36,94–106` with `tests/arriving-worker.test.ts:20–47`. Exercise `takeCommand` with injected time and remote evidence. | Vary one signal at a time, the exact hour, unrelated activity, explicit override, both flag positions and an assigned worker. Inspect ownership after refusal. |
| Desktop uncertainty and stale titles | Reuse `tests/runtime-claim-factories.ts:4–16`, `tests/board-runtime-factories.ts:5–10`, `tests/runtime-codex-scan.test.ts:18–29`, `tests/board-runtime-views.test.ts:48–125`, `tests/board-rank.test.ts:69–91` and `tests/page-model.test.ts:69`. | Vary source, app and machine independently. Check ordinary lane text, filtered JSON and page rendering. Compare `selectionWorld` and the launch decision before and after showing explanations. |

The ordinary command, hub and fake remote suffice for the reproduced failures. For actual Git transfer, existing examples are `tests/sender.git.test.ts:32–51` and `tests/handover.git.test.ts:80–137`. Only name a real Git test when the phase needs that boundary. Keep new tests independent of the user's installed cache and live servers.

## Reuse decisions for creation

- Reuse the writer and equality functions. A narrow typed interface can remove a second author parameter. In a disposable Bun type check, distinct native and crew string types caught cross-assignment and comparison, but comparison to plain text still passed. Decide where the caller must carry the full actor.
- Keep the claim decoder's legacy UUID rule distinct from crew token parsing. Preserve anonymous trees, provider IDs, worker launch keys and human approvals. No universal string normalizer or broader ownership gate.
- Reuse the current writer transition and sender lease if the saved shape must change. Decide when a transition is unavoidable and how an old sender drains. Exercise valid old work alongside incompatible work. Do not restart other sessions just for reading.
- Keep observation and action separate. The ordinary command can explain missing coverage without certifying a free workspace. Preserve partial results and local-only reads. Decide how the board describes a recent, unobserved worker and which claims can be linked.
- `tests/runtime-boundaries.test.ts:139–173` protects import direction. Preserve the existing exceptions list. The installed lesson candidate check returned none. No general lint pass or new simulator is justified by these findings.
