---
created: 2026-12-24T20:11:32-08:00
updated: 2026-12-24T20:11:32-08:00
status: prep
area: [tools, sub-commands, tests]
domain: [spec-workflow, runtime-integration]
scope: [improvement]
related:
  - cloud-workers: starts the workers in Claude's cloud that must not stop on a prompt either
  - dead-workers-never-block: owns the rule for when a worker has ended; a waiting worker is not an ended one
  - oversee-crew-spec: wrote oversee-crew.md, which sends the user to a stuck worker today
---

# Workers Never Wait On Prompts Spec — prep stage

Reconnaissance in progress. See `product-brief.md` for the business intent and
`research/` for verified codebase findings. `/spec create workers-never-wait-on-prompts` writes the spec
body once recon is locked, and finalizes this metadata.
