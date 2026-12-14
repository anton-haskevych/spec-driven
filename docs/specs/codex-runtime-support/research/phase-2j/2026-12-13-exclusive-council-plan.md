# Rank 7 · Code council on exclusive participation · 2026-12-13

Scope is the project writer contract from startup through cleanup. Three independent Codex reviews used the adjacent recon and preflight notes before implementation.

| Reviewer | Standing question | Verdict and adopted amendment |
|---|---|---|
| Architecture maintainer | Layers, clean code, maintainability and smells | Share the narrow session operation from paired-session.ts:122. Retain paired selection, approval, restart and enrollment bytes. Bind the exclusive floor instance to enrollment at joined-controller.ts:141. |
| Reliability engineer | Recovery and late effects | Only activate against initial provisioned evidence. Inspect every registration including stale actors. Keep assigned writes distinct from paused cleanup. Recheck before archival, removal and decision effects in joined-follow.ts:129–160. |
| Integration test lead | Caller and fixture validity | No paired fixture, injected approval or seeded floor. Check registration and dispatch from the command, zero catalog calls on conflict, ambiguous ownership, missing or replaced floor at tick, restart and archive. |

All identified the same silent downgrade risk on restart at joined-crew.ts:70–78. Use the persisted enrollment and original floor identity, plus fresh live checks. No additional launcher, general writer migration or machine policy change. No product forks.
