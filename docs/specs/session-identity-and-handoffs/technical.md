# Technical contracts

Paths are relative to `skills/spec/tools/`. Baseline `6268289d`. The [caller inventory](research/2026-12-25-wave-1-session-boundaries.md), [failure probes](research/2026-12-25-wave-2-recovery.md) and [test map](research/2026-12-25-craft-shared-cases.md) distinguish reproduced behavior from the changes below.

## 1. Joined notes, first release

```text
phaseCommand → phaseContext → recordWriter.note → withWriteNotice
    joined phase read                  RecordWorld.actor or anonymous tree
              └───────────────┬─────────────────────┘
                       note intent
              ┌───────────────┴─────────────────────┐
       dry run and save                      overlay and send
              └──────── same noteEdit decision ─────┘
```

The public commands stay `phase note <spec> <phase> --file <path>` and `--clear`. Both use the existing actor from `recordWorld`. Make the attributed constructor accept the actor and request, with no caller-supplied author string. Project to `by = actor.ref.id` only for the saved form. Preserve `{at, by, note, actor?}` on the phase. Only genuinely anonymous requests use the existing tree label. Keep the refusal for ambiguous runtime evidence, the cloud proxy's launch key and the file writer's handling of questions. Leave `askerOf` for questions.

### Compare what was read

Carry the expected previous handoff with the saved note intent. Use a digest of an ordered tuple of the decoded prior time, by, body, runtime, source key, ID and normalized host. Use explicit absence for no note and distinguish a missing expectation in legacy data. Use `core/digest.ts` and one projection across creation and replay. Resolve the actual phase before capturing it. Do not include tasks, other questions, changes to the session stamp or the whole phase version.

1. Check incoming author consistency and required fields in the original shape before any no-op. Keep the strict phase reader. Refuse a newer note by its time only for an edit without an expectation. With one, the clocks of two computers decide nothing. The author of the old note need not be the new writer.
2. An absent clear is unchanged. An identical note from the same actor is unchanged. A different actor writing the same words is a new attribution. Preserve legacy behavior for a repeated anonymous note.
3. Compare the expectation to the current note on the dry run, inside the save transaction, in the local overlay and on each fresh tip. On a mismatch refuse the edit with the reason from [design](design.md). Never recapture the expectation from a newer tip. Retry against changed tasks when the note still matches. Two queued edits from one person must each observe their own predecessor.
4. Use the existing record patch and author stamp. Preserve explicit removal of an inherited actor on legacy replacement in `plan/ops/change.ts`. A refused or unchanged edit adds no stamp or new queued action. The marker in `record/confirmed.ts` reconciles a push whose acknowledgment was lost. Recheck the actual phase and waiting rows after a race.

Equal values can hide an intervening handoff. A draft based on absence must not reappear after another writer leaves a note and clears it. Keep the confirmed record tip with the local expectation and account for earlier queued note edits by marker. When the tip moved and equality is ambiguous, use phase-specific history to distinguish an intervening handoff change from a task-only update. Check the steps between tips, since comparing endpoints misses a write followed by a clear. Preserve valid local chains whether predecessors are still pending or confirmed. Supply this evidence from the record and sync adapters outside the transaction. No Git inside a planner, hub write or local-only read. Of all handoff changes since that tip, landed and then queued, the last must be the writer's own predecessor or there must be none. A history that cannot be read is tried again. A proven change or a replaced record is final. Then keep the draft available and leave the remote untouched.

### Conflicting or uncertain delivery

Distinguish a sender retry from a fresh command. A new invocation reads a new plan. In `skills/spec/handoff.md`, reconcile a missing reply against the pending change and confirmed result before another clear or update. Recheck the current handoff and open questions. A replacement calls for a fresh decision about what remains, never an automatic second clear. A repeat against a locally empty phase still reports a matching pending clear. Use the note result and local queue for that distinction. Keep other commands' output unchanged.

In A, handle a saved note that cannot safely apply before the sender's ordinary drop path. Atomically retain the full original change, marker, scope and reason locally as it leaves active replay. Keep the board's note visible. A short notice points to the recoverable draft through existing record status, even after the author closes and the notice is read. Keep private text local. A normal correction starts from the surviving note and gets its own marker. Never resend the displaced draft automatically. Reuse this handling in phase 3.

Make the decision on one saved change independently testable. Check original evidence before normalization. Pass a typed recovery outcome from planning through grouping to settlement. A valid change waiting for its own predecessor stays ordered. An unrelated hold cannot turn invalid evidence into an indefinite wait. Keep previously landed and unchanged outcomes separate. Leave callbacks in the sender and atomic disposition in the record store. No parsing refusal text.

Expose durable, project-scoped recovery through `ChangesHere` independently of `waiting` and `notKept`. Follow the hub's existing copy-on-recovery pattern for originals. Status must distinguish outstanding recovery from successful delivery immediately, even for another session. Keep the notice policy intact. An intentional correction resolves only its matching recovery after confirmation. It counts as intentional when its session was shown the full text. A routine note by somebody who never saw it leaves it open.

The cloud handover in `crew/actions/deliver-cloud.ts` composes a note before the writer is built. Pass the original observation through the internal note request. A second read cannot silently replace it. Save the text and that observation in the worker's row before writing the note, so a repeated step replays the same request. Across carry ticks reconcile the saved operation with its actual result before composing again. An empty queue can also mean conflict. Report retained work once through the crew's existing reporting path, preserving stranded commit references and the successor note. Avoid a retry loop or false delivery. Keep `inItsName`, provider choice and approvals unchanged.

### Local version boundary

The remote phase format stays unchanged. The extra expectation is local. Old readers reject extra arguments on a known command. A renamed command can get stranded and permit later changes to pass it. Reuse the existing minimum writer mechanism in `hub/schema.ts`, `hub/change.ts` and `hub/open.ts` for the first incompatible saved note. Reserve the next free writer version after checking concurrent hub changes. Couple the floor change and insertion in the same guarded transaction. No increase on opens, dry runs, refused or unchanged edits. Keep the original move timestamp. A floor is machine-wide. Explain its reach in the release notes and name a session only on evidence it is incompatible.

Use the project sender lease to order the change with any active older sender. An already-open reader can read after the floor rises. Prove a sender paused before work or before pushing cannot consume, discard or acknowledge the new row. Respect existing lease ownership and death recovery. Do not steal a live turn or wait for remote delivery in `finish`. Test damage recovery with pending rows and an older writer trying again. If safe coexistence fails, leave the original data intact and stop the release.

Old saved notes lack a baseline. Preserve their original evidence and check for prior landing first. Keep proven no-ops and valid legacy reads. Never manufacture a matching expectation on replay. Where a competing note cannot be excluded, return the change with a visible explanation and retain its full content for reconciliation. No storage backfill. Do not require changes to tick replay, board discovery or claim takeover to ship these protections.

For the old file queue, `old-files/landed.ts` reconstructs candidate writes against historical versions. Preserve the historical note semantics solely for this proof in `landedAmong`. Never reuse that permissive reconstruction for an unproven live write. A clear already proven in history needs no correction even if a replacement has appeared.

The sender turn covers one project. Exercise two projects sharing the hub, one with an older sender and a pending closing when the other first saves an incompatible note. Reuse `sync/wait-for-turn.ts` and ordinary wake-up paths to resume pending work under a compatible sender without a new remote tip. Test recovery after loss of the minimum writer metadata with surviving rows. Restore at least the floor those rows require before admitting writers, as for cloud workers. Keep the hub independent of plan decoding.

## 1a. Installed recovery

Phase 1a waits for the merge of 1. It has no PR and cannot wait on the deployment marker it helps establish. The release owner verifies the authorized installed package and records normal Codex recovery with the original worker in its own checkout. Only after both are verified and deployment is confirmed does the release owner mark **1** deployed. Check the marker on the shared board. Completion of 1a alone cannot satisfy the downstream `needsDeployed` edge on 1. See [the recovery procedure](phases/phase-1a-installed-recovery.md).

## 2. Compare the right holder

| Evidence | Comparison and use |
| --- | --- |
| Session reference | `sameSession` compares runtime, source key and native ID. Retain the original reference whenever available. |
| Writer | `sameActor` includes `sameHost`. Preserve person checks where the operation already binds the holder or document owner. |
| Claim or crew row | A crew token identifies its app within the existing grammar. Match project, spec, phase, token and machine before treating an observed claim as local. Use `isHere` and the current holder's recorded person where available. |
| Release | Match the intended owner before selecting the SHA. Keep the exact remote lease to detect a later replacement. An old closing may retire itself without deleting a successor's ref. |
| Human approval | The quoted person or existing approval record supplies authority. Sender, author and claim holder confer none. |

Share the holder comparison across active loss checks, queued code ticks, automatic folder sends and delayed return. Carry host through `sessions/phase-folders.ts`, `sync/why-commits-wait.ts` and `sync/give-back.ts`. Use stored folder and closing evidence. Keep direct release scoped to the original folder. Preserve the distinction between an unread hub, a known loss and a voluntary return. A local successor may continue work already saved before return. A foreign successor's branch and claim must survive. Preserve saved copies, existing review holds, the main-document exception and the rule allowing a different phase in the same folder.

Carry enough holder evidence through `sessions/board-now.ts`, `listeners.ts` and `news-rules.ts` to recognize a change of machine. Read old listener state without guessing a remote author. The stamp already wakes on a new claim SHA. Do not grant authority from historical news. Preserve the old session's ability to leave information and the separate refusal for an ended crew worker.

Check delayed code ticks at the branch callback even when the original folder was released or removed. A missing active loss row cannot prove permission. Compare the saved writer and available closing evidence to the refreshed claim. Keep a valid local continuation distinct from a foreign takeover. On folder reassignment update session, person and host together. Keep the previous copies' authors, references and outstanding work intact.

Hub schema 23 adds nullable `events.machine` for claim events. A release counts for a session only on a matching machine. Legacy rows remain readable and supply no machine evidence. Listener JSON keeps the string `holder` and adds `holderMachine`. Only a confirmed local retake resets that phase's baseline before a notice. The remote claim format and minimum writer stay unchanged.

The Git sender and simulator share `sync/tick-commit.ts` before either can move a branch. A closing retains the person and machine of each selected claim even if Git identity changes. A different person taking the same folder gets a separate saved ref. Pickup can still read the previous copy with its original author.

## 3. Save once and replay as the original writer

At the queue boundary preserve the database row's identity. Read the author column as actor and facts only. Never spread it over the row. A malformed envelope naming an adjacent ID, command, arguments or marker must leave that neighbor untouched. Preserve original bytes for recovery before any lossy decoding.

At the command boundary use the actor for tick and tree-import authors. Keep questions, human answers and gate evidence distinct. Keep join direct. Compare any coexisting original actor, facts and embedded tick actor with `sameActor`, plus their native ID mirrors. Decode explicit fields strictly before removing `unpushed`. Unknown extensions cannot disappear on the way to the sender. Reuse the existing planners for local save, `withUnsent`, `nextGroup`, migration and sender. Validate original evidence before a plan can reach either `bring` path, including one waiting on an older edit. Never stamp as the draining session.

Reject contradictions before a new save. For an existing contradictory row, preserve its full original payload, marker and reason outside the active send set, with no branch send, stamp or visible overlay for that change. Use the existing hub transaction, record status and notice delivery. A truncated notice alone loses the work. Avoid a permanent retry with no way out. The next ordinary correction must allow recovery without replaying the rejected row. Independent changes proceed. Keep valid board holds, remote retries, marker reconciliation, release ordering and quick close intact.

Local `record status` shows the original task evidence, writer data, reason and marker of a retained tick. After a session reads it, a new tick for the same spec, phase and task links that recovery to the correction's marker. Confirmation retires the matching recovery even after a lost reply. An unrelated tick or a correction that fails leaves the original available.

Old import checks historical landing before inferring a missing legacy actor. Retain the moved files. A malformed supplied actor is different from an omitted one. Keep valid session-only Claude ticks and older tree-only records readable. Use `crewId` when comparing current unsent writers to worker rows during migration. Do not infer that a worker must restart from the token's spelling.

## 4. Pickup and deliberate continuation

Use qualified actor plus local host for self-exclusion. Match a remote claim to a registration by machine, person, qualified reference and spec. Preserve the narrow legacy claim decoder in `claims/document.ts`. Crew tokens and launch keys have distinct grammars. Match copies by phase, original crew key, machine and person. Keep a saved copy offer independent of the summary. Preserve questions, branch selection and the one-time restore choice.

Use one phase-activity decision in `context/last-sign.ts` for the pack and the claim command. Use the newest relevant claim time, holder's branch commit, phase tick, phase note or saved-copy turn end. A session stamp alone is display evidence. Test the strict less-than-one-hour boundary. The person's explicit takeover bypasses that recency question. Keep local unknowns protected, check release holds and preserve the displaced-session meaning of “continue”. Align the operand parsing in `crew/assignment.ts` and `commands/claim.ts` for both supported flag positions. Preserve the distinction between a person, assigned worker and oversight of a crew.

Select matching holder evidence **before** taking the newest time. For joined ticks and notes prefer the original qualified actor and `doneAt` or `handoff.at`. A later writer cannot hide an earlier holder action. A delivery commit's author and time alone cannot establish fresh work by that holder. For a clear or legacy record, use only attributable evidence in the existing bounded history, preserving uncertainty when absent. For file phases use the phase's actual note path and the same branch evidence in pickup and claim. Keep copy offers independent of summary filtering.

Pickup pins each claimed branch once. Its commit can supply evidence even when the documents are unchanged. File notes use the spec directory on that branch. Joined history reads up to 50 changes to the phase and loads the relevant document versions in one local batch. A clear can be attributed from its co-written registration. A missing registration leaves the clear's author unknown. A registration by itself never starts the hour.

The dispatch and claim command share `claims/request.ts`. Assigned workers cannot use either personal choice to recover a slot. A displaced session sees the successor and needs an explicit takeover. A local session label alone gives no advice about continuing.

## 5. Show evidence without changing permission

Use `sessionRefOf` in `sessions/own.ts` only for proven crew tokens. Stored claims, including rows in the hub, use `decodeClaimRecord` with the appropriate legacy source. Keep qualified remote references intact and distinguish cloud launch keys. Group exact structured matches only at rendering time in `plan/revision/view.ts`. Keep both the worker ID and claim SHA in the protected preview. Leave uncertain matches separate.

Reuse `attributeRuntimeSessions` and `attachRuntimeSessions` before filtering. Carry current unmatched local Codex claims and recent local registrations into `observationHealth`, even if the daemon completed its scan. Use `sessions/list.ts` for the 24-hour cutoff. Retained seven-day history and remote-only reports do not require that local coverage. Reserve “working now” and active chips for observed work.

Inject configured readers into ordinary display, crew board, page JSON and served refresh at the command boundary. Build page sessions from the same qualified inputs via `buildPageWithSessions`. Keep the shared scheduling loader unchanged. The page never imports a command or host adapter.

- Bind only explicitly configured readers through `commands/crew/worker-hosts.ts` and the existing runtime boundary. Keep `runtime/read-sessions.ts` source-bound. Retain normalized partial results from `scanLoaded` under existing budgets, close connections and scope by the deepest registered workspace. Stored claims can require coverage but cannot choose an endpoint. A successful daemon scan covers loaded threads there. It cannot certify that Desktop is idle.
- Combine qualified observations with recent registrations and current claims. Show app, person, phase when held, machine and freshness. The claim outranks a stale title. Label registration-only activity as last reported. Keep unobserved local Codex sessions unknown when a Claude list is empty. Preserve remote-only reports and deduplicate only exact matches. Apply to focus, person, crew display, page chips and revision assignment summaries. Keep page input limited to answers.
- Keep the existing conservative `safe` decision. Compute display reasons even when a row already lacks a star. Carry known overlaps in `sharesWith` and expose sibling or tree reasons alongside the existing coverage warning. Preserve them in ordinary single-lane text and filtered JSON. Do not set crew `coordination` merely to explain an overlap. Compare `selectionWorld`, preview and launch outcomes with the same inputs. Keep local-only reads free of connections and preserve published status's separate claim judge.
- Use [the board examples](design.md#board) for the normal surface. A complete roster of Desktop chats, new background services, new prompts, cloud selection and scheduling changes are outside this work.

### Display fields

Board version 3 keeps `sharesWith` and adds `overlaps` with the shared paths and `sharesWithPhase` for a sibling conflict. A missing star alone says nothing about the files. The crew still receives `coordination` only when overlap is the sole obstacle. Session rows include the app. An unobserved report has unknown status and its last write time.

Page sessions carry `activity` and `since`. The age refers to the observed state, report or claim as labelled. Only a report supplies `lastWriteAt`. The writing indicator requires a busy observation and, for a phase-specific card, a matching phase. Unclaimed reviews remain visible on the board.
