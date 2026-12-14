# Phase 3b · Code council on registry callers · 2026-12-12

Scope — migrate private admission and its disposable Git callers, preserving recovery under qualified capacity.

- architecture, architecture maintainer for long-term maintenance, layers and clean architecture
- recovery, reliability engineer for generation, leases and preservation of uncertain work
- proof, test infrastructure maintainer for clean code, smells, fixture integrity and host safety

Three independent read-only Codex reviews launched together and completed before coding. Inputs were the adjacent registry-callers recon and owner preflight, technical.md:121–127, skills/spec/principles.md and cited seam files. No local persona library.

## Verdicts

| Question | architecture | recovery | proof |
|---|---|---|---|
| Plan | Adopt 1 and 2, tighten 3 | Approve 1 and 2 and first red, revise 3 | Conditional approval, keep first red |
| What hurts | Capturing an obsolete predicate | Inventory drift during observation | Catching a probe as an ordinary hold |
| Change | Recompute generation binding and add second red | Pin scope before and after sampling, independently verify its digest | Explicit stopped row, record effects and check negative Git paths |
| Main risk | A policy callback alone cannot identify recovery | Granting authority without a verifiable scope | False green when a negative read never reaches Git |

## Adopted

| Plan change | Verified reason |
|---|---|
| Use mandatory typed reader dependencies, explicit missing evidence only in the negative fixture, keep installed composition pending before discovery. Check the pinned expectation before and after observing, and validate supplied coverage before Git. Keep later registration, disk and controller checks. | All three. crew-registry-read.ts:130–154 and crew-registry.ts:28–50 previously reached external reads first. |
| Use a paired test factory with independent fixture membership and a typed stopped background row. Forward current dynamically and read mutable live data for every nonce. Record unexpected calls outside catches. Require positive Git activity on linked and stale refusals. | proof and architecture. sessions/agents.ts:13–25, crew-registry-capacity.ts:139–141 and crew-worker-lifecycle-git.ts:118–119,192,200. |
| First red on the published main registration only. Second on a lost delivery acknowledgement. Bind the registration digest and a recomputable scope digest into generation. Keep strict equality for admission. A saved run without scope requires no request, policy check, matching generation and verified scope binding. | architecture and recovery. crew-delivery-archive.ts:70–72 and crew-delivery-recovery.ts:54–56 have only the generation. worker-start.ts:120 and worker-reconnect.ts:91 also pass checks. |
| Test forged scope with unchanged generation and attempted new admission, then reopen after a membership change with a saved unknown slot and verify identical bytes. Preserve the existing reconciliation and reuse assertions. | All reviewers. worker-authority.ts:117–118,234–238, crew-worker-lifecycle-git.ts:159–264. |

## Not adopted, and why

- No general callback exception to generation or scope verification. Use a separately verifiable digest as recovery suggested, avoiding another stored field. An older unbound reservation stays held.
- No expansion into the late machine lock window at managed-run-capacity.ts:19–24 and reservations.ts:78–88, unrelated fixture cleanup or status. The controller owns those paths.

No forks. Goal — a qualified private reader can reserve and recover one disposable execution slot without invoking a host. One coupled change with two behavioral regressions and the focused checks in recon.
