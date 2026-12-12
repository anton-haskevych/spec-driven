# Phase 1 council on the plan (2026-12-11)

Scope covers rendering under section limits and recovering effective inputs.
- Data integrity engineer owns layering and clean architecture across record and file reads.
- Tooling maintainer owns long-term maintainability and clean code at the rendering boundary.
- Adversarial test engineer owns test smells and fixture validity.

Inputs were the adjacent recon and preflight, technical.md and the cited source. All three were read-only.

## Verdicts

| Question | Data integrity | Tooling | Testing |
|---|---|---|---|
| What hurts? | Separate guide reads | Lost task boundary | Unverified overlay |
| Change? | Carry provenance | Share typed cuts | Check effective state first |
| Biggest risk? | Stale merged note | File fallback after merge | Default layout ignores note |

## Adopted

| Amendment | Evidence under skills/spec/tools/ |
|---|---|
| Preserve base and merged components on notes. Keep file for scope only on record notes. | plan/phase-notes.ts:22–40, core/in-flight.ts:38 |
| Carry record identity and task end through joined composition. Recover only omitted parts. | plan/state-source.ts:73–105 |
| Share one typed prefix cut for rows and lesson pointers, keep whole notes separate. Keep native recall at zero matches. | context/packs.ts:134–179 |
| Use the loaded guide for execute playbook selection. Expose unresolved matching. | playbook/playbooks.ts:40–46 |
| Prove the overlay before testing delivery. Include exact limits, mixed tags and an interrupted envelope. | record/overlay.ts:11–22, tests/record-factories.ts:29–37 |

## Not adopted, and why

No conflicting recommendations. Existing approval checks and status routing stay in place.
