---
kind: gotcha
applies-to: [phase 1, 3, 5]
created: 2026-12-26T12:55:41+00:00
---

# An unjoin can precede the first banner

When main refuses a banner, another clone still sees plain progress after
an export removes the record. Keep the decision to stay in files with the
record deletion, as well as in exported progress. Only a deliberate rejoin
can clear it. Check this at the winning record tip on every retry.
