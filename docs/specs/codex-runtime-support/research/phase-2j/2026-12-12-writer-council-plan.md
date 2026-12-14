# Phase 2j code council · 2026-12-12

Scope is deciding whether a mixed writer check can spend either installation read, including recovery after changed evidence.

- architecture reviewed dependency direction, long-term maintainability and clean architecture.
- authority reviewed mixed writer authority, failure modes and recovery.
- traces reviewed test observability, code smells and clean code.

Three parallel independent Codex reviewers. Read-only opinions on the phase, adjacent recon and preflight notes and source. No delegate ran tests or code.

## Verdicts

| Question | architecture | authority | traces |
|---|---|---|---|
| Verdict and risk | Amend. A callable loses its extra method when wrapped. | Amend. A wrapper could restore eager reads. | Amend. Direct tests alone miss that fallback. |
| Change | Require prepareHost, sessions and readProject at the protected entry. Read inventory first. | Bind delayed reads to one receipt, signal, caller and observation. Compare participants across reads. | Test zero CLI and RPC calls, then clear the missing job and require both positive rounds. |
| What bites | installed-selection.ts:25–40 and paired-operations.ts:92–96 forward calls. | Independent refresh and cleanup bypass discovery at paired-operations.ts:35–54 and paired-cleanup.ts:69–99. | verified-absent with a live peer is contradictory. Use an actually empty peer roster. |

## Adopted

| Change | Why |
|---|---|
| Replace preflight's optional method with an explicit protected project entry requiring preparation. Keep explicit atomic mixed readers separate. No ambient session fallback. | All three identified forwarding loss. A forwarded atomic function cannot satisfy the staged contract. |
| Read inventory before receipt preparation, run the shared join before installation and after it, and compare the selection and scope. | architecture and authority. writer-participation.ts:85–117 accepts raw selections. writer-project.test.ts:140–164 requires a post-read check. |
| Validate rows in the host, clone and bind receipts, use the existing cancellation signal before effects. | authority. writer-host.ts:46–95 previously validated rows after installation. |
| Red on missing job, then valid retry, unavailable receipt and refresh loss, canceled delayed receipt, genuine verified absence versus closed mixed peer, missing preparation and changed inventory. | traces and authority. Assert counts for both runners and never infer safety from a refusal alone. |

## Not adopted, and why

- No blanket reorder of legacy callbacks. paired-operations.ts:110–118 requires completed host observations to pin an operation. The serialized owner must migrate installed-selection, peer selection, paired initialization, locked refresh, retry and prune together. These composition sites and installed acceptance remain held.
- No single-writer success on this API. writer-contract.ts:41–58 and ownership-entry.ts:27–52 require both installations even after proof of exclusive participation. The approved restart remains mandatory.
