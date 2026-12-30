# Phase 5: what each host delivers

All of it comes from tests. No live session ran on either host: this machine has no Codex, and a cloud worker may not run the plugin's own commands. Nobody has watched an agent follow these answers.

| Case | Claude Code, through `spec.ts` | Codex, through `codex.ts` |
|---|---|---|
| Resume from a copied package | Procedure and pack, exit 0 | The same |
| The guide is missing from that package | Stop, then the pack that was read, exit 1 | The same |
| Every mode, its alias, the mode last | Same renderer, sizes under 28,000 | Whole procedure once, one dispatch, commands translated. Execute, crews and sitters have tests of their own |
| Pack of 5, 20 and 40 KB on resume | Beside the guide, then whole with the guide named first. Of 40 KB Claude itself shows only the start and saves the rest | Always both |
| Finished local status, table and JSON list | Equal to the plain command | Equal to the plain command (status, list) |
| Finished live status | Not compared at this entry | Equal to the producer's table |
| Old layout without a table | Not run | `status.md` whole |
| Paused or stale spec on resume | Not run | Equal to the plain pack |
| Missing spec, worker without its spec, sitter without a name | Not run | One line, no procedure |
| Resume, then work on the offered phase | Not run | Two reads, no Git command that writes, procedure for that phase |

The producer behind the rows marked "not run" is the same on both hosts. Published status returns before any of the changed code. Prep into create and the author's launch of a review are covered by phase 4's tests and rules, which still pass.

Changes of mode inside a chat are instructions. Tests check that the rules name the right files and entries, not that an agent obeys them.
