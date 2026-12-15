# Workflow capabilities

The entry declares the workflow profile before a mode runs. Existing Claude entry has the full managed profile and keeps its current behavior. A missing or failed native bootstrap is a refusal, never permission to use Claude defaults.

## Ordinary daily work

Use [the project checkout](native-entry.md#ordinary-daily-work) and the shared mode procedures. Local resume and reports need no live daemon. Direct execute, review, update, handoff and babysit select their own mode. Commands that change state verify the active session and target, preserve writer protections and use the shared handlers. Only assigned workers use crew authority. Preserve review holds. Never use Claude for Codex launches or detached cleanup.

## Ordinary planning

[Planning](native-entry.md#ordinary-planning) uses the project's shared idea, prep and create procedures, including authorized document publication, registration, cards and plan creation. Keep the brief and design decisions with the author. Respect writer protection and project policy. This grants no phase claims, execution, review, launch or cleanup powers.

## Ordinary crew

The [native crew entry](native-entry.md#ordinary-crew) uses the standard run file, scheduling, lane worktrees, claims, project checks, Git publication and PR flow. A named run needs a spec on the shared record. Only the assigned worker carries out its phase or babysits the assigned PR. Respect project approvals, review holds and writer protection. A protected checkout requiring another writer must stop and preserve the work. A crew assignment does not expand the capabilities of an unrelated local pilot or observation.

## Project observation

In a normal Git checkout Codex can inspect named status, named context, list and board through the verified [observation entry](native-entry.md#project-observation-in-a-normal-checkout). This mode can refresh local read caches and display queued edits. It cannot reserve work, register a session, change shared records, publish, flush pending edits, launch workers, open the board page or act on suggestions. A refusal ends the operation. Keep the existing pilot restrictions for isolated work.

## Local writer recovery

[Local board summary](native-entry.md#read-the-local-board) is available through the exact canonical Codex request `page summary`. The last local snapshot shows up to five open questions, unfinished cards and joined plans per section. It can be read offline when origin is configured. Queued edits are counted separately. Live publication, session activity and claims are unverified.

[Local queue status](native-entry.md#inspect-unsent-board-changes) is available through the exact canonical Codex request `record status`. It checks local evidence only. An absent or unreadable queue cannot establish current publication. This read cannot send or discard changes.

[Recovery](native-entry.md#recover-an-existing-writer-record) is a separate, explicitly confirmed local operation on a previously paired checkout. It cannot activate a fresh project, claim a phase, publish work, change hook trust or grant permission to execute a spec.

## Local pilot

`Workflow: local-pilot` permits only explicitly named spec/phase `resume`, `execute`, `update`, `handoff` and `status`. Native entry must verify its candidate and source before declaring this profile. The shared dispatcher enforces concrete command/sub-action limits in `tools/runtime/workflow-capabilities.ts`.

| Operation | Local-pilot result |
|---|---|
| Context, implementation/spec edits, focused checks | Allowed in the verified exclusive separate clone |
| Recall, doctor, graph, named readiness, gates/playbooks/settings | Existing local tools; execute gate text only within this profile |
| Exact-phase tick/park/unpark/note, ledger/in-flight edits, local commits | Allowed; validate spec edits explicitly |
| Claims, takeover/release, remote mirrors, board/list allocation | Unavailable; no ownership acquired or released |
| Placement, worktree cleanup/prune | Unavailable; remain in the verified checkout |
| Fresh local pickup | Only on an explicit handoff continuation request, at the same clean commit in the same isolated checkout. See [local pickup](native-entry.md#local-pickup) |
| Push, PR/deployment/publication, managed launches, crew | Unavailable; report local work and leave these pending |
| Planning (idea, prep, create) | Use ordinary planning in the original project |
| Review | Pending independent native reviewer acceptance |
| Automatic hooks | Trusted edit feedback supplements explicit checks. Installation alone cannot confirm delivery |

Apply the same operation check to direct commands, automatic steps, retries and suggested follow-ups. Status prints the table and summary, then stops. Resume stops at Stage A, even with a phase hint. Neither mode permits changes before separate resume confirmation. Only direct execute or confirmed resume can enter the implementation loop. Update and handoff permit local progress, lessons and commits for their named target. Their orientation pack grants no other mode.

Preserve user approval gates, including stale plans, unanswered questions, design decisions and task evidence. A project setting, gate, playbook or embedded command cannot expand the profile. Skip managed instructions including join, session stamps, sync, publication, Next sessions and close-check. Report pending steps. Never act on an unsupported recommendation. Do not retry a refusal with raw `spec.ts`, shell Git publication, a copied command, Claude factories or manual ID aliases. Local Git inspection/commits and explicitly authorized implementation/test tools remain available. The pilot is a workflow boundary, not an OS sandbox against arbitrary manual commands or unrelated sessions.

Canonical recon can spawn native subagents within the initiating session's work. Verified descendants do not count as independent occupants: the adapter checks `parentThreadId` against `source.subAgent.thread_spawn.parent_thread_id` and follows the observed chain on the same source. A native child can also carry `forkedFromId`. That field alone grants no exemption. This grants no new claim, mode, publication or independent-session authority. Unrelated roots, another root's children, forks without native parentage and unverified ancestry still receive the existing occupation refusal. Full reviewer/persona binding remains separately required.

In execute, skip placement, claims, PR lookup/push and later per-commit pushes. Keep recon/preflight, TDD, validation, local commits and progress. A blocked phase parks locally; do not publish its note. Before edits, run existing `lessons recall`; after spec edits use existing `issuesForWrittenFile` and doctor, correct errors before continuing. Keep explicit checks available even when hooks are installed.

In update, take the entry's explicit phase instead of querying claims. In handoff, retain reflection, ledger/in-flight, doctor and local commit. Skip publication, claim release, prune, PR/babysitter decisions and the board/launch-based Next sessions block. Report **Local restricted handoff complete** only after the local checks and commit. Name the commit, outstanding work and any parked question. Ownership, remote publication and cleanup remain unavailable. For an explicit request to continue the phase in a fresh session use [local pickup](native-entry.md#local-pickup) once and report the observed outcome separately. Otherwise stop. Never claim safe close from a local commit or launch acknowledgement.

Resume preserves Stage A's halt and Stage B's selected context. A fresh native session must bind this candidate and explicit checkout/spec/phase again. Full workflow parity remains required by `docs/specs/codex-runtime-support/workflow-parity.md`; the pilot changes delivery order only.
