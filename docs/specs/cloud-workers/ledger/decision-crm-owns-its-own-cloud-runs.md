---
kind: decision
applies-to: [phase 6, 6a, 7a]
created: 2026-12-23T23:50:33-08:00
---

# This repo tries cloud workers on itself, CRM owns its own runs

Anton, 2026-12-23: "'team-cloud-setup' gotta own the stuff for CRM [specific] runs and validations. We could easily use our spec-driven
plugin repo to dogfood itself and test and validate [phases] via cloud workers. But CRM Dance will own its own setups with the environments
and tools and stuff"

- No phase here waits for a CRM phase, a CRM machine or a CRM run.
- The first three phases that the released plugin sends to the cloud are phases of this repo: phase 7, then two at the same time.
- CRM's `cloud.ready`, its first runs, and which of its phases can't go are planned in `team-cloud-setup`.
- A fault in the plugin that a CRM run shows is fixed here.
