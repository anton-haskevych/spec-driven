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

1. Check incoming author consistency and required fields in the original shape before any no-op. Keep the existing newer-note refusal and strict phase reader. The author of the old note need not be the new writer.
2. An absent clear is unchanged. An identical note from the same actor is unchanged. A different actor writing the same words is a new attribution. Preserve legacy behavior for a repeated anonymous note.
3. Compare the expectation to the current note on the dry run, inside the save transaction, in the local overlay and on each fresh tip. On a mismatch refuse the edit with the reason from [design](design.md). Never recapture the expectation from a newer tip. Retry against changed tasks when the note still matches. Two queued edits from one person must each observe their own predecessor.
4. Use the existing record patch and author stamp. Preserve explicit removal of an inherited actor on legacy replacement in `plan/ops/change.ts`. A refused or unchanged edit adds no stamp or new queued action. The marker in `record/confirmed.ts` reconciles a push whose acknowledgment was lost. Recheck the actual phase and waiting rows after a race.

### Local version boundary

The remote phase format stays unchanged. The extra expectation is local. Old readers reject extra arguments on a known command. A renamed command can get stranded and permit later changes to pass it. Reuse the existing minimum writer mechanism in `hub/schema.ts`, `hub/change.ts` and `hub/open.ts` for the first incompatible saved note. Reserve the next free writer version after checking concurrent hub changes. Couple the floor change and insertion in the same guarded transaction. No increase on opens, dry runs, refused or unchanged edits. Keep the original move timestamp. A floor is machine-wide. Explain its reach in the release notes and name a session only on evidence it is incompatible.

Use the project sender lease to order the change with any active older sender. An already-open reader can read after the floor rises. Prove a sender paused before work or before pushing cannot consume, discard or acknowledge the new row. Respect existing lease ownership and death recovery. Do not steal a live turn or wait for remote delivery in `finish`. Test damage recovery with pending rows and an older writer trying again. If safe coexistence fails, leave the original data intact and stop the release.

Old saved notes lack a baseline. Preserve their original evidence and check for prior landing first. Keep proven no-ops and valid legacy reads. Never manufacture a matching expectation on replay. Where a competing note cannot be excluded, return the change with a visible explanation and retain its full content for reconciliation. No storage backfill. Do not require changes to tick replay, board discovery or claim takeover to ship these protections.

## 1a. Installed recovery

An authorized release owner confirms A is actually selected by Codex. Record deployment against phase 1 only with the required confirmation. The board's `needsDeployed` checks completion plus deployment. It does not infer deployment from a merged PR. The release owner records evidence for 1a after installation. A live recovery needs the original worker's authority and actual checkout. The release owner observes, never substitutes a new writer or spends another session's approval. See [the recovery procedure](phases/phase-1a-installed-recovery.md).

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

## 3. Save once and replay as the original writer

At the command boundary use the actor for tick and tree-import authors. Keep questions, human answers and gate evidence distinct. Keep join direct. Compare any coexisting original actor, facts and embedded tick actor with `sameActor`, plus their native ID mirrors. Decode explicit fields strictly before removing `unpushed`. Unknown extensions cannot disappear on the way to the sender. Reuse the existing planners for local save, `withUnsent`, `nextGroup`, migration and sender. Validate original evidence before a plan can reach either `bring` path, including one waiting on an older edit. Never stamp as the draining session.

Reject contradictions before a new save. For an existing contradictory row, preserve its full original payload, marker and reason outside the active send set, with no branch send, stamp or visible overlay for that change. Use the existing hub transaction, record status and notice delivery. A truncated notice alone loses the work. Avoid a permanent retry with no way out. The next ordinary correction must allow recovery without replaying the rejected row. Independent changes proceed. Keep valid board holds, remote retries, marker reconciliation, release ordering and quick close intact.

Old import checks historical landing before inferring a missing legacy actor. Retain the moved files. A malformed supplied actor is different from an omitted one. Keep valid session-only Claude ticks and older tree-only records readable. Use `crewId` when comparing current unsent writers to worker rows during migration. Do not infer that a worker must restart from the token's spelling.

## 4. Pickup and deliberate continuation

Use qualified actor plus local host for self-exclusion. Match a remote claim to a registration by machine, person, qualified reference and spec. Preserve the narrow legacy claim decoder in `claims/document.ts`. Crew tokens and launch keys have distinct grammars. Match copies by phase, original crew key, machine and person. Keep a saved copy offer independent of the summary. Preserve questions, branch selection and the one-time restore choice.

Use one phase-activity decision in `context/last-sign.ts` for the pack and the claim command. Use the newest relevant claim time, holder's branch commit, phase tick, phase note or saved-copy turn end. A session stamp alone is display evidence. Test the strict less-than-one-hour boundary. The person's explicit takeover bypasses that recency question. Keep local unknowns protected, check release holds and preserve the displaced-session meaning of “continue”. Align the operand parsing in `crew/assignment.ts` and `commands/claim.ts` for both supported flag positions. Preserve the distinction between a person, assigned worker and oversight of a crew.

## 5. Show evidence without changing permission

- Bind only explicitly configured readers through `commands/crew/worker-hosts.ts` and the existing runtime boundary. Keep `runtime/read-sessions.ts` source-bound. Retain normalized partial results from `scanLoaded` under existing budgets, close connections and scope by the deepest registered workspace. Stored claims can require coverage but cannot choose an endpoint. A successful daemon scan covers loaded threads there. It cannot certify that Desktop is idle.
- Combine qualified observations with recent registrations and current claims. Show app, person, phase when held, machine and freshness. The claim outranks a stale title. Label registration-only activity as last reported. Keep unobserved local Codex sessions unknown when a Claude list is empty. Preserve remote-only reports and deduplicate only exact matches. Apply to focus, person, crew display, page chips and revision assignment summaries. Keep page input limited to answers.
- Keep the existing conservative `safe` decision. Compute display reasons even when a row already lacks a star. Carry known overlaps in `sharesWith` and expose sibling or tree reasons alongside the existing coverage warning. Preserve them in ordinary single-lane text and filtered JSON. Do not set crew `coordination` merely to explain an overlap. Compare `selectionWorld`, preview and launch outcomes with the same inputs. Keep local-only reads free of connections and preserve published status's separate claim judge.
- Use [the board examples](design.md#board) for the normal surface. A complete roster of Desktop chats, new background services, new prompts, cloud selection and scheduling changes are outside this work.
