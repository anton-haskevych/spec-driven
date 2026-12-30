---
kind: decision
applies-to: [phase 5]
created: 2026-12-30T12:00:00+00:00
---

# The live briefing names the role, and it is read once

Loading `oversee-crew` in Claude only names the next call, `crew overseer --guide`. The answer to that holds the role's guides and the briefing. `spec.ts` removes the flag, so the plain command prints what it always did. Codex runs the briefing with its one request.

A session that may only ask for the crew gets the takeover rules. The operating guides are named there for after `crew start` gave it the crew. Don't make it run the briefing again for them.

A transition into this mode uses the same two steps.
