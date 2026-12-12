# Reading a file handoff from the other host

A fresh Claude session read the exact committed note from Codex. A separate project demonstrated the reverse. The receiver stopped after showing the note and asking for the next decision. The receiver changed no remote refs.

| Private commit | Docs policy | Installed trial |
|---|---|---|
| `63ed48cd` | Main | Codex stopped after origin accepted both branches. Another process verified the same approval and publication, then released the claim. Claude read the note. Only the selected phase note changed on main. |
| `63ed48cd` | Branch | Codex published its feature branch and Claude read the note. Main stayed at its original commit. No board record was written. |
| `11e7ec93` | Main | Claude resumed, confirmed the claim, committed work and saved the note in a separate commit. It published after a separate answer, released the claim and ended registration. Codex read the note and asked to sync. |
| `33b24fe1` | Main | A controlled failure interrupted Claude before sending. The claim and commits remained. A new request and a new approval sent the unchanged note. Fresh Codex read it and stopped for confirmation. |

The first three cases used executable revision `sha256:187bf9e326ad3660bd7322e729fcf4a93c6bb12f8ba7b5a7e43e973650ff4b7e`. The interruption trial used `sha256:1adcaafeb793225cefc4eab63f07329255016310eae59eb775dc54c7174d63fe`. The controller separately checked the private test drivers. All projects used local bare origins and isolated installations. The Claude sender used the SDK with scripted approvals checked against the actual transcript.

## Round trip in the same project

On private commit `5cc6d27f`, Claude sent the first file note on main. Fresh Codex showed the committed note and asked to sync. After sync it released the temporary claim and showed the note again before a separate confirmation to resume. Codex kept the first code change, committed its own file and a new note separately, then published and released. Fresh Claude read the new note without writing. The main commit changed only the note. Both code changes remained on the feature branch. No claim or active registration remained.

This test used the same executable revision as `33b24fe1`. It covered a single project with docs on main. Replacing the packages after multiple transfers still needs separate proof.

## What remains

An earlier Codex attempt stopped before publication. Its original cause remains uncertain. The test checkout retains its claim and both unpublished commits. Do not infer permission to resend from a local marker.

Repeat this round trip for docs on the feature branch and joined plans. Verify takeover and interrupted operation on one release candidate. Keep public shared Codex writes disabled.
