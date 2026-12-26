---
kind: gotcha
paths: [skills/spec/tools/tests/simulator/**, skills/spec/tools/commands/crew/phase-places.ts, skills/spec/tools/commands/take-claim.ts]
created: 2026-12-26T17:33:00+00:00
seen-in: [work-kinds]
---

# A takeover observes a worker for one command

Origin can accept a claim while a replacement occupies the place without a claim. The delayed callback can only swap the worker it saw. A new command checks who owns the claim and who runs now. On a fake remote the same owner could take over a changed running row that the delayed callback had just refused. Keep the worker snapshot on the request and the phase to retry on the session.
