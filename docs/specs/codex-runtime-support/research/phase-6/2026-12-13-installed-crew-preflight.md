# Phase 6 · Installed crew personal preflight · 2026-12-13

Inputs are the phase 6 entry, approved installed milestone in pr-opening.md:36–48, adjacent recon and skills/spec/principles.md. Paths below relative to skills/spec/tools.

## Findings that change the plan

| Lens | Finding and amendment |
|---|---|
| Clean code | runtime/codex/entry.ts:63 handles every injected status. Route only the requested overseer or assigned worker. Keep pilot isolation intact. |
| Architecture | runtime/codex/crew-worker-host.ts:105–112 checks the pair only on the default path. Putting an injected controller in front of it cannot constitute installed evidence. Resolve required sources before effectful readers or enrollment. Keep the adapter in charge of composition. |
| SOLID | runtime/codex/joined-crew.ts:79–91 returns display text. Carry explicit continuation from actual selection or close. Never infer success or permission to retry by parsing that text. Keep the existing scheduler. |
| Domain | commands/worker-step.ts:68,150–169 and runtime/codex/worker-cleanup.ts:60 exclude spec lanes. Lane proof includes the approved command set, tested head, spec tip, immutable attempt and exact release. Never translate a crew request into a second interactive publication request. |
| Guard coverage | tests/crew-joined-start-git.ts:136–152 supplies the entire caller binding. Add actual packaged refusal and exercise the production dispatch from raw arguments with external ports in Git cases. tests/crew-joined-work.ts:15–55 bypasses bootstrap. Exercise a reserved entry before any edit. |

## Amendments and defaults

Use the canonical and alias request text and loaded skill. Make the legacy path specific to pilot use. Compose JoinedCrew at the entry from the existing external evidence ports. Stop at missing paired writer authority before either reader. Carry independent typed next-pass handling through the named route with a fresh selection and explicit holds. Preserve status, pilot, board and PR behavior. Verify worker identity from the original assignment. Reuse the managed lane preparation, gate execution, conditional push and release checks. Hold divergent or changed trees, missing trusted gate mapping and uncertain control. Only disposable file origins in tests. No live calls or public activation. No product fork.
