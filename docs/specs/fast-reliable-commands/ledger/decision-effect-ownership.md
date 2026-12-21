---
kind: decision
applies-to: [phase 2, 3]
created: 2026-12-20T16:42:57-08:00
---

# Only one caller may send an unresolved operation

Before a Git push or worker input can leave, reserve that step against its original owner and source. Use exclusive creation and conditional advancement. Atomic replacement alone lets two callers run the same hook or send the same message. A later caller checks the original result without repeating the action.

Keep Git evidence with publication. Keep worker evidence in a separate assignment-keyed file under `crew/briefs/`. Older readers reject extra reservation fields. The socket callback happens after submission. An acknowledgement, a completed turn and a free slot are separate facts.

See [review findings 2 and 7–9](../reviews/2026-12-20-interruption-recovery.md).
