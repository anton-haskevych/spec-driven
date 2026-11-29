---
kind: decision
applies-to: [phase 6]
created: 2026-11-28T19:39:03-08:00
---

# The context nudge comes back: warn at 500K, insist at 700K

Reverses `docs/specs/spec-loop-automation/ledger/decision-no-context-nudge.md` (Anton, 2026-09-30: "the once-per-session
'context ≈ N tokens, hand off' hook is unnecessary").

Anton, 2026-11-28: "I ask agent to handoff at about 400K-700K context", then "I would say 500K tokens rather than 400K".
A session scan found ~12 sessions where he had to say "you're running out of context, do the full handoff", one mid-test.
`autoCompactEnabled: false` in his settings means compaction, the old stop signal, never fires.

Fixed thresholds in code (`WARN_AT = 500_000`, `INSIST_AT = 700_000`), no setting: `nudge-at` was removed once and
`tests/settings.test.ts:46,55` still expects it to be unknown.
