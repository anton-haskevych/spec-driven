---
kind: decision
applies-to: [phase 1, 3, 4]
created: 2026-12-27T19:22:31-08:00
---

# Keep the accepted local and remote versions together

An isolated commit deliberately omits unrelated local history. Its remote ID alone cannot tell a later author which local edits have already landed.

Carry the exact authorized paths and deletions from capture through resolution. Save the local version and accepted destination commit for each covered path before clearing progress. Use the local version as the next comparison base. Credit only those edits in close and unsaved warnings. A later local change stays visible even when the previous delivery succeeded.

Include previously accepted paths even when the diff from the original base is empty. If a mixed save added a file and the author then deleted it, both the original base and the current source lack the file. Only the accepted local version shows that the deletion is new. When a different request confirms a missing reply, credit the original proposal in that same transaction.

Keep the original request key when another sender takes responsibility for checking delivery. If that check also loses its reply, the next attempt must still distinguish the two requests. Otherwise it can confirm the first plan while reporting the second as published.
