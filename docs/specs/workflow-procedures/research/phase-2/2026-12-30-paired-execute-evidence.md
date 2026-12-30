# Phase 2: what each host delivered and what it did

Package: this branch at version 2.120.0, loaded from source.

## Claude Code 2.1.358, live for the first turns

A throwaway shop with a folder as origin, a hub of its own and one code phase. Both sessions stopped at a limit of three turns.

| | Typed in a new chat | Sent by a crew |
|---|---|---|
| Start | `execute loyalty 1` | The same request, with a brief made by `renderBrief` in the system prompt and its row in the hub |
| Job in the answer | Build the phase, started directly | Build the phase, assigned by a crew, hand back to its overseer |
| Files | start-phase, execute | worker, start-phase, execute |
| Cut or saved by the host | no | no |
| Order of its first steps | Announced the phase, read what the pack links, Stage B, `trees place`, `join` | Read the saved pack, the linked documents, principles and handoff, then `trees place` |

- Neither opened `execute.md`, `start-phase.md` or `worker.md`. Both opened `worktrees.md` for a placement that was refused, because the shop had no default branch.
- **Not seen live:** recon, preflight, council, code, hand-off and the PR decision. Longer runs, and one of a merge-back worker whose task opened again, were prepared. The permission check of the cloud session refused to start them, because they would have run unattended with broad rights.

## Codex, not live

This machine has no Codex. Tests cover its entry: direct, alias and the generated first message, a wrong revision, and the order of the answer. Nobody has seen where Codex cuts it.

## Checked with tests, through the entries and the crew's dispatch

- Direct, alias and assigned code phases get the same steps. Only the worker gets the rules on parking, approvals and the PR.
- Work without code, a merge back, a review's corrections and a phase the worker finished itself get no recon, preflight, council or test-first step.
- A task that opened again, a question without an answer, a missing startup check, a paused or stale spec and a wrong revision get no procedure.
- An answer counts only for its question, when a person gave it before the launch.
- A session that a crew sent and that asks for other work, or whose launch was closed, is stopped and never treated as a direct owner.
- A pack that doesn't fit is whole in its file, with the byte count of the assignment.
