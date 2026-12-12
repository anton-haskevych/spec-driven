# Editing a plan from Claude and Codex on the same project

Private build `5cebe992` used executable revision `sha256:b286e75004a8b254c5731511bedc04ceacb98bc8fc91a93c9864d8e87a23b5e9`. Both installers used separate catalogs. The project was a disposable file-only Git origin with docs on main. The test controller supplied scripted approvals on separate native turns.

## What each user could see

| Action | Independent observation |
|---|---|
| Claude joined an existing spec, edited one task and added focus. | A fresh Codex session read the live second plan version from an unchanged clone. It saw the new task text, its unchanged sibling and the matching Claude editor. |
| Claude ended its own registration on a separate confirmation. Codex then approved another edit from the original checkout without pulling. | An independent Claude reader with the published banner saw the third version, the new wording, the unchanged sibling and the correct active Codex session. |
| The editor deliberately paused before ending. A subsequent approved end removed its registration. | Fresh Claude still saw the third version and the Codex editor on the last change. No active session was shown. |

The board advanced from join `50ef331` through task edits `643fd50` and `36f6a28`. The two registration ends were `9da87cc` and `2fd750b`. The second end left the task commit intact. The original checkout stayed at its pre-join commit. Only the separate reader took the fast-forward containing the board banner.

## Interrupted field change

After the approved edit and end, the same Codex session requested a focus change. The test deliberately failed the Git send after preview. The board retained its earlier focus. A fresh pending read reported one local change. An explicit sync request displayed the proposal. A separate confirmation sent the queued change and left no pending entries. The final record `3d4aa88` had focus `should` and plan version 3. There was no claim or registration left. The test verified final refs after removing the scoped installations.

## Scope

The installed write trials used the private SDK and Codex drivers. The reads used the installed observation and Claude context paths. Isolated planning and execution still prevent automatic publication, as checked in the [local trial](../phase-6/2026-12-12-installed-workflows.md). The evidence covers these specific task and focus changes, with an initial connection and a failed send. It does not establish disconnected startup or general conflict resolution.

Other projects retained their registrations after incomplete attempts. A reader missing its ledger index returned an empty context even though it fetched the new record. Later fixtures included that index. Do not clear an old registration using evidence from a newer build. Shared Codex writes remain disabled in the public workflow.
