# 6a.4 · Validation council

Scope covers checking a guide between board acceptance and the first prose commit. Inputs are the adjacent guide recon and preflight.

- The ownership reviewer covered architecture, Git evidence and local board reads.
- The test reviewer covered maintainability, clean code and false positives in assertions.
- The release reviewer covered user recovery and incomplete creation.

## Verdicts

| Question | Ownership | Tests | Release |
|---|---|---|---|
| What can fail? | A matching field by itself proves too little. | A timestamp warning masks the intended failure. | A record can land without progress. |
| Change | Require a successful Git read. | Check the actual doctor report with complete headers. | Check the local progress stub. |
| Biggest risk | Treating a hand edit as creation. | Ignoring all changed fields. | Confusing installed and candidate evidence. |

## Adopted

| Change | Reason |
|---|---|
| Require a matching initial record, starting commit, local board stub and no previous progress. | `commands/plan.ts:55–70` orders these effects. |
| Filter status alone in the shared validator. | `hooks/frozen-plan-edits.ts:26–44` protects owner, focus and ship independently. |
| Exercise valid metadata and simultaneous owner drift before publishing the guide. | `commands/doctor-file.ts:34–39` reports problems in the body. |
| Keep the installed failure in the result. | Candidate validation does not update a released package. |

## Not adopted

No new source of board state. Use the local effective plan for feedback. This check grants no publication authority. No forks.
