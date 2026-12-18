# Parallel startup and feedback, December 17, 2026

Two three-wave investigations and a council covered admission, startup, waiting and recovery. Source baseline `eed270cb`, runtime 2.93.6, Bun 1.4.4. Paths start at `skills/spec/tools/`. The [technical plan](../../technical.md#4-reliable-parallel-startup-and-crew-monitoring) holds the decisions. The experiments below used local records, disposable projects, isolated Git origins and simulated hosts. No worker was restarted for this investigation.

## Why inventory stopped

Times are Pacific on December 17. In the original `competition-directory-enrichment` run, 1a launched at 16:01:01 and received its initial context at 16:01:25. The tool truncated a 14,587-token result. A second command ran from 16:01:41.172 to 16:01:41.467. It exited with `native entry: writer protection: workspace lease held; check the pending operation`. A reservation continuity file appeared at 16:01:41.425, between the initial reservation and the 8b receipt. Hosting launched at 16:01:45. The timing implicates checkout binding. No surviving lock identifies the holder.

In 2.56.0 (`cfde02a0`) automatic selection allowed one worker per spec. Version 2.63.0 added parallel groups. The closer comparison is 2.89.0 (`5c147bb2`), which allowed parallel groups without the nested reservation lock. Version 2.90.0 (`b92f5c1f`) added that lock. Current Claude and Codex dispatchers share the conflict.

- `commands/crew/launch-session.ts:55–95` reserves, places, binds, sends, saves the receipt, then records the launch. Waiting for dispatch does not wait for the claim. Each reservation change enters `crew/reservations.ts:74–115` separately.
- `runtime/legacy-writer.ts:44–75` marks ordinary effects. `workspaces/coordination.ts:34–42,134–184` places the nested crew transaction under the shared Git directory's exclusive lock. It excludes every other ordinary marker. In reverse order the existing worker can instead block the controller, including after a send.
- In a disposable overlap, context, join and claim all failed before entering the worker callback during 8b binding. Gate lookup still worked. A narrower in-memory experiment allowed both claims and denied a competing owner. It classified fixture workers explicitly. Production must validate actual assignment scope.
- Removing all ordinary exclusion **or** waiting indiscriminately around admission let a concurrent independent release remove a reservation after a retake had reused its authority. One claim remained with zero reservations. See `commands/claim.ts:69–85` and `crew/independent.ts:58–80,108–119`.
- `crew/machine-participants.ts:17–26,67–70` also rejects a temporary claim file or lock directory before target filtering. A clean read worked, a temporary file invalidated it, and a lock directory threw. This was a separate reproduction.

## Worker costs

The first Codex hosting worker ran the following five commands on a ship-alone branch. Durations are from command start and end events. Git counts are from a separate replay of that sequence through both installed packages with a local bare origin, a simulated Codex daemon and a stubbed Claude roster. They count commands that contact origin, excluding setup, PR lookup, retries and project checks.

| Command | Recorded seconds | Origin calls per host | Evidence |
|---|---:|---:|---|
| First context | 9.628 | 2 | Board fetch and advertisement, ownership, graph, doctor and references |
| Context again | 4.625 | 2 | Both complete outputs contained the same 58,420 characters |
| Join | 7.051 | 6 | Two default-branch checks and a board check, each with fetch and listing. Already joined. |
| Claim | 16.210 | 3 | Local activity checks, remote claim push, fetch main and publish worker branch |
| Push | 4.586 | 2 | Fetch and standard push at unchanged HEAD |
| **Sum** | **42.100** | **15** | **82.891 seconds elapsed** from first context start to last push completion, including intervening work |

Board `c181c61769` placed F among the ship-alone groups. The 8b claim recorded 16:03:15.798 after command start at 16:03:15.530. Its Git commit `62b2948a9d` was created at 16:03:22 before the remote claim push. Approximately 6.5–7.5 seconds preceded that commit, followed by 8.7–9.7 seconds including remote and local work. The tracking reflog shows a new branch at `a0a65d342e` during the claim. The branch save used `SAVE` and skipped hooks. CRM's standard push invokes Git LFS. The message “already on origin” describes the commit count and alone cannot prove publication.

CRM's `docs/specs/_playbook/gates.md:6–17` requires session-start before claiming. This run looked up the gate and fetched after the claim. Align `skills/spec/execute.md` with project order. Never count an omitted prerequisite as a saving.

### Component comparisons

- On the incident board with later local files, linked context measured 19,565 characters versus 64,010 inlined. Required references still need reading. Both forms traversed the graph twice. One local render requested the sorted board paths 809 times. See `commands/context.ts:125–151`, `commands/doctor.ts:37–44`, `questions/read.ts` and `record/view.ts`.
- Three cached CRM board snapshots, including `c181c61769`, used later cached docs with 514 specs, 3,314 phases and 12 listed trees. Common input setup was 341–508 ms. Broad assembly took 1.83–2.10 s, versus 25–33 ms for the joined target on the same inputs. State, layout and activity agreed, including competing 8b work. These numbers exclude workspace scans, remote operations, queue changes and the rest of the command. `workspaces/views.ts:12–18` skips joined copies. `board/joined-activity.ts` derives activity from task evidence, PR stage and branch paths.
- Removing the duplicate render would have left 37.475 s of those commands. Eliminating all three repeat calls would leave 25.838 s. Roughly 24 s also assumes the measured local assembly difference transfers. These are projections for this trace. The full join can repair missing enrollment and publication still owes the hook and PR checks. No fixed latency target or Claude wall-time claim follows.

## Monitoring and completion

The plugin run's board recorded q1 at 16:06:40 (`5c8e8ddf`), then tasks 2.1, 2.2 and 2.3 (`0ffdf808`, `6fbd3bdf`, `eb4b4bae`). A 1,800.24 s wait returned only a heartbeat. Tick surfaced q1 at 16:30:13, 23m33s after the record changed. `commands/crew/wait.ts:26–62` compares roster lines only. `plan/ops/tick.ts:35–51` changes task documents without incrementing the plan version.

| Reproduction | Result on the original paths |
|---|---|
| Worker blocked at the first sample | Both hosts waited 30 simulated minutes. A later persistent transition was seen on the next poll. A transient state between polls could vanish. |
| Completed job retained for a missing handoff | Every new wait can wake immediately on the same terminal status. |
| Unavailable or malformed roster | Repeated Claude CLI failures yielded a heartbeat. An unreadable row could look gone. A failed Codex scan could end the wait. |
| Empty named run, first phase complete, second open | Both installed entry paths kept it running in the control case. |
| Final task queued with matching actor and `unpushed: true` | Both installed paths wrote `state: finished` on `crew tick --no-launch` while the published task remained open. |
| Last phase document unreadable | Both installed paths finished based on the remaining visible phase. `plan/state-source.ts` can omit a damaged phase. `commands/crew/tick.ts:107,193–195` tests only the returned set. |

One simulated 30-minute wait with zero read latency, 20 loaded threads, three active workers and one watched ID made 2,484 Codex requests. Reusing entry and inspecting just that worker and turn produced 207. Both paths saw a blocker at 21 s on the 40 s poll and missed a blocker already present at entry. Claude used 91 roster reads. Counts measure calls, not processor use. Cross-thread notification coverage remains unverified.

## Integration review

The ordinary `spec.ts` and `codex.ts` import graph reached 705 local modules and no test files. The production wait has a small dependency set. Importing the whole tick or board loader there would pull in selection, PR synchronization and plan notice effects. `page/refresh.ts` demonstrates coalescing. The page's five-second network polling is unsuitable for idle crews.

| Structural finding at the baseline | Integration constraint |
|---|---|
| `crewTick` spans 83 lines, `ordinaryCrew` and `nativeCrew` 78 each | Extract observation, retirement and host inspection. Keep eligibility and recovery decisions independent of I/O. |
| `crew/reservations.ts` 249 lines, `commands/claim.ts` 245, `board/load.ts` 243, `commands/crew/tick.ts` 240 | Move focused reads and decisions out before extending those callers. Use typed arguments instead of growing positional lists. |
| `crew/background-admission.ts:148–150` archives and removes ownership before `commands/crew/tick.ts:109–129` updates history | Reproduce interruption at each boundary. `crew/ordinary-picks.ts` currently treats the remaining launch as unsafe. |
| `tests/crew-ordinary-git.ts:102–137` waits through two ticks, skips simultaneous context and claims one worker | Extend the ordinary caller fixture. The retired scheduler under test support does not exercise either installed entry. |

The Phase 2 group B branch at `7d92146a` already handles retired phases and unpushed tasks, checks question targets in `plan/revision/view.ts` and supports a revision layout. Recheck the integrated base. Reuse those readers with Phase 3's selection decisions. Confirm publication independently even for a queued board change whose code already reached origin.

The council favored narrowing conflicts, retaining ownership through recovery and keeping unrelated cleanup separate. `withWorkspaceReadLease` and several old reconciliation helpers have only test callers. `carryReservations` still writes continuity files after the reservation commit. Removing that legacy bookkeeping needs its own compatibility review. A separate fixture also showed a failed final PR report clearing pending delivery at the close-out boundary. Preserve actual delivery evidence when changing that path.
