---
date: 2026-12-25
spec-phase-at-review: 1 Hand off safely from Codex
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: handoff-recovery
---

# Review of handoff recovery

*Source of record. Keep this snapshot unchanged. The review applies actionable findings to the spec and ledger.*

## Summary

**Fix then proceed.** Ship the joined note correction and successor protection together in A. A correct writer ID alone still lets an old operation replace somebody else's work. The durable unit is the original change, including the state it was composed against. Who delivers it, who now holds the phase and who approved the work are separate questions.

The independent whole-spec council covered simplicity (S), failure recovery (F), the teammate picking work up (U) and developer experience (D). Verified council changes preceded the five independent specialists, principal engineer (P), integration architect (I), adversarial tester (T), code quality (Q) and prior art (R). All nine reported, with three delegate slots at a time. All five specialists recommended corrections within the design.

Reviewed main `eef0923a` and joined plan v2, six phases and 21 open tasks. The live prediction said “review first”, flagged the words “published status” in 5.4 for inspection and required the merge of 1 before 1a. The former is a branch fixture for the existing status reader. The latter is a real release check. There is no reason to change the edges, task wording, approvals or PR groups. The project reported no graduating lesson.

## Forks put to the user

None. Preserve the person's deliberate override and the quiet-hour rule. Keep A alone in the one-spec crew. The release owner records deployment of 1 only after authorized installation, normal recovery and confirmation. Only the original workflow-context phase 2 worker may continue its pending handoff under its existing approval. The downstream owner manages the sole wait on deployed 1.

## Resolved by the synthesizer

1. Put note recovery in A at the existing record boundary. A conflict must survive independently of the notice. Phase 3 reuses that decision for other writes.
2. Keep note comparison local. Check intervening handoff edits when the same value can hide a replacement. Avoid changing the public phase document or treating any task edit as a conflict.
3. Use original action evidence for pickup and the existing claim decoder for stored claims. Keep assignment versions and scheduling inputs separate from their presentation.
4. Use the controlled sender and independent origin readback for delivery proof. Keep release-only checks in 1a and leave the existing live worker alone.

## Findings

Paths below start at `skills/spec/tools/` unless stated. Verified means checked against the source, plan or a direct consequence of the specified rule. These are design findings. The review did not run a live takeover, simulate a release or claim to reproduce a production incident.

### 1. Keep the full draft after a conflict
High · verified · consensus · S F U Q R · ledgered

`sync/send.ts:84–99` calls `record/unsent.ts:74–79` to delete rejected rows. `record/change-words.ts:7–17` clips text at 160 characters. `sessions/dropped-changes.ts:9–34` can withhold another session's notice for a day. The events table does not survive replacement like unsent work does (`hub/schema.ts:40–53`). In A, preserve the full change with its marker and reason atomically. Read it independently via local record status after closure, notice consumption and hub recovery. A successor must see both the surviving note and the recoverable draft.

### 2. Separate conflicts from waits before effects
High · verified · consensus · P Q · ledgered

`record/next-group.ts:41–98` treats an absent planner result as unreadable and can turn a refusal into a same-spec wait. A waiting path can call bring. `record/with-unsent.ts:9–13` also lacks facts. Classify the original input before normalization. Carry a typed recovery decision through planning and settlement. Keep a real predecessor wait distinct from invalid evidence, prior landing and a final conflict.

### 3. Keep queue identity outside the author envelope
High · verified · unique-insight · S

`record/unsent.ts:34–37` spreads parsed author data over the row. A stray ID or marker can redirect settlement. Project only the validated actor and facts, preserve malformed payloads and test that an adjacent row survives. This is a malformed-input case. Normal producers need no new user checks.

### 4. Reconcile a missing reply before issuing a fresh clear
High · verified · consensus · S U

`skills/spec/handoff.md:93–95` issues a clear. `commands/phase/context.ts:21–32` reads anew on another invocation. The latter can adopt a replacement as its initial state. Reconcile the original change first and reconsider the current note and questions. `plan/phase-writer.ts` renders saved and unchanged differently. A repeated offline clear should still identify pending delivery without implying the board was updated.

### 5. Bind cloud composition to the original read
High · verified · unique-insight · I

`crew/actions/deliver-cloud.ts:53–67` composes text from an earlier note. `commands/crew/cloud-ports.ts:96–100,136` reads the plan separately from creating the writer. `crew/actions/carry-cloud.ts:136–152` can repeat that operation. An empty queue in `plan/send-first.ts:13–20` cannot prove which outcome occurred. Preserve the composition baseline and reconcile across ticks, including a conflict. Retain stranded work and the launch identity.

### 6. Historical proof and new permission differ
High · verified · unique-insight · R · ledgered

`old-files/claims-and-changes.ts:141–142` passes the same planning family into import and historical matching. `old-files/landed.ts:32–54` needs operations to compare prior versions. Use historical semantics for that comparison only. A landed legacy clear and an unproven one must both spare the replacement, with only the latter returned for reconciliation.

### 7. A machine-wide transition can interrupt another project
High · verified · unique-insight · F

`hub/change.ts:205–218` guards every project. `record/sending-turn.ts:17–42` and `sync/wait-for-turn.ts:12–24` work per project. Check recovery of another project's pending close without a remote tip change, a stolen live lease or a new service.

### 8. Reconstruct protection from surviving work
High · verified · unique-insight · F

`hub/replace.ts:24–30` may lack readable minimum-writer metadata. `hub/open.ts:78–84` already restores a minimum from cloud rows. Preserve the required floor for recovered incompatible notes even when metadata is missing. Exercise an older reopen with the existing disposable hub fixture.

### 9. Prove delivery independently of the overlay
High · verified · unique-insight · D

`tests/packaged-entry-fixture.ts:35–43` inherits the environment. `sync/start-sender.ts:10–14` suppresses detached delivery in tests. Follow `tests/sender.git.test.ts:32–51` in the packaged case. Isolate the hub, drive the sender and check origin's phase, marker count and claim alongside the local queue. Keep the file-backed case.

### 10. Check queued commits even after voluntary close
High · verified · consensus · T I · ledgered

`sessions/closings.ts:36–43` marks work released. `sessions/phase-folders.ts:130–136` checks active or displaced rows. `sync/sender-ports.ts:112–121` relies on that answer before the branch push. Exercise a foreign takeover after offline close for equal and distinct IDs. Check the original writer against the refreshed holder even when the folder row is gone. Preserve the legitimate local continuation in `tests/simulator/two-people.test.ts:170–179`.

### 11. Refresh the entire folder holder
Medium · verified · consensus · T I

`sessions/phase-folders.ts:57–64` can replace only the session while `sync/send-work.ts:101–104` uses the stored person and host for copies. Change current holder fields together on admission. Preserve earlier copies and their references. Verify pickup under a changed Git identity.

### 12. Select the holder's work before reducing to one time
High · verified · consensus · P I T · ledgered

`context/last-sign.ts:23–31,50–59` picks a Git entry before checking the author. `record/ref.ts:77–84` and `publish/commit-onto.ts:19–29` use the delivering clone. Prefer original action times and qualified actors (`plan/ops/tick.ts:98–110`, `plan/ops/phase-state.ts:78–83`). A later non-holder entry must not hide a recent tick. An old action arriving today does not restart the hour.

### 13. Feed pickup and continuation the same evidence
Medium · verified · unique-insight · T

`context/pick-up.ts:128–144` chooses file or board history. `context/last-sign.ts:50–67` defaults to record history at the claim command. Use the same phase and branch evidence for both callers in both homes. Check a recent file note followed by another author's branch commit.

### 14. Make shared edits visible
Medium · verified · unique-insight · D

The initial code map had no paths. `graph/nodes.ts:94–99` and `graph/overlap.ts:14–23` compare table paths. List the actual callers. The two paths shared with workflow-context are handoff instructions and the context command. Its phase 2 entry and branch diff touch neither. Coordinate later edits without making its recovery a prerequisite of A. The worker-host registry also appears by suffix in overseer-continuity. Inspect actual edits at pickup.

### 15. Wire every display caller
High · verified · consensus · I Q

`commands/crew.ts:20–26`, `page/load.ts:8–12`, `commands/page.ts:45–49,70–74` and `page/serve.ts:56–67` bypass ordinary display. Inject configured readers at the entry and reuse `page/model.ts:164–172`. Exercise JSON, refresh and crew board with the same inputs. Leave `commands/crew/tick-ports.ts:18–25` and selection separate.

### 16. Group assignment labels only
Medium · verified · consensus · D P Q · ledgered

`plan/revision/assignments.ts:25–57` mixes claim and worker rows. `plan/revision/preview.ts:135–147` protects assigned phases with those rows. Use `claims/document.ts:51–57` for legacy claims and `sessions/own.ts:14–17` for known crew tokens. Preserve both versions and group only exact matches in the view. A non-UUID legacy ID starting with the Codex prefix is a useful control.

### 17. Distinguish recent reports from observed work
Medium · verified · consensus · U Q R

`sessions/list.ts:10–13,27–39` distinguishes 24-hour activity from seven-day history. `board/observed.ts:21–35` sees source failures but a successful list can still omit a current registration. `page/sessions.ts:38–44` infers writing from age, which drives `page/render-now.ts:65` and `page/cards.ts:77`. Reuse qualified joins, report unknown coverage for unmatched current local evidence, and reserve active indicators for observation. Check ordinary lane output alongside filtered JSON.

### 18. A cleared note can look like the initial empty state
High · verified by design · unique-insight · T

In the proposed value comparison, absence before a write and absence after a successor writes and clears are equal. A delayed write could revive finished work. `plan/ops/phase-state.ts:72–82` leaves no timestamp on clear. Distinguish intervening note edits using the original confirmed tip and phase history when needed. Account for queued predecessors and ignore unrelated task changes. Retain the draft if continuity cannot be established. This is a counterexample to the proposed rule, not an observed incident.

## Rejected or unverified

No unsupported incident claims entered the verdict. The broad use of the crew decoder for stored claims would break the legacy control in finding 16. A universal history scan on every read would burden local work. Limit history checks to ambiguous replay and keep Git outside pure decisions. No new command, release wait, worker launch or takeover is needed for review. Implementation and installed recovery remain untested here.
