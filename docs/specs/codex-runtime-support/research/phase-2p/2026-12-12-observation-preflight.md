## Findings that change the plan

1. plan/pr-sync-send.ts:20–31 is legacy. Changing recordPr would affect open and merge and miss managed sync entirely. commands/managed-pr-sync.ts:75–92,188–212 and tests/managed-pr-sync.test.ts:203–217 intentionally support historical merges. Put the stricter boundary around the managed handler.
2. page/managed.ts:28–54 takes a lease. runtime/codex/record-status.ts:168–214 captures an installed session. Keep local inspection below both with read-only inputs. plan/export.ts:18–28 reports missing pointers and accepts a frozen progress source. Preview is evidence only.
3. tests/real-git/tripwire.ts:5–12 omits Git and fixture files and only catches PATH Git. tests/real-git/scan.ts:19–39 omits type imports. Neither proves absence of host discovery. Inspect effects and inject all ports. The confirmed controller fix and INT1–4 changes must be checked before running. The existing fake ref uses full SHA-1 values (tests/fake-ref.ts, commitId), so the first assertion can use a realistic pinned tip.

## Clean Code against observation

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Names | Bites | inspectLocalRecord and sendApprovedPr describe separate capabilities. |
| Functions | Bites | Limit snapshot extension in record-status.ts to four parameters and separate projection. |
| Comments | Inert | |
| Objects and data | Bites | RecordView has no commit method. |
| Errors | Bites | Result and null queue in record-status.ts outrank exception or null avoidance. |
| Boundaries | Bites | Use PrEvidence rather than transport JSON. |
| Tests | Bites | Red on managed sync accepting a changed link, isolate pending file tests. |
| Classes | Inert | |
| Simple design | Bites | planExport already projects tasks. |

## Clean Architecture against observation

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency | Bites | Inject managed handler into sender to avoid command import cycle. |
| Circles | Bites | RecordView data, planExport policy, page projection, Codex adapter. |
| Boundary data | Bites | Pass normalized PrEvidence and copied request. |
| Humble object | Bites | Keep nativeRecordReader capture outside tests. |
| Policy and detail | Bites | GitSeams isolates publication. |
| REP | Inert | |
| CCP | Bites | Keep the approval guard with PR sending. |
| CRP | Bites | No writer in local page input. |
| ADP | Bites | No runtime imports from plan into Codex. |
| SDP | Bites | Project from SpecPlanFiles. |
| SAP | Inert | |
| Screaming architecture | Bites | Keep export evidence on the page, no new command. |
| Tests outermost | Bites | fakeCheckout only in tests. |

## SOLID against observation

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP | Bites | Reader sees pending work, approving editor alone can trigger sendApprovedPr. |
| OCP | Bites | Legacy merged state remains available in recordPr. |
| LSP | Bites | Preserve refused and failed RecordPort outcomes. |
| ISP | Bites | Local projection takes no board lease. |
| DIP | Bites | Require explicit recording ports for handler tests. |

## DDD against observation

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Language | Bites | pageSummary says local and pending. |
| Entity and value | Bites | PR number and head are distinct in PrDoc. |
| Invariants | Bites | Managed handler checks authorization, sender checks approved linked target. |
| Aggregate | Bites | Only status of one linked PrDoc may change. |
| Cross-aggregate | Bites | Compare latest PR before board push. No distributed atomicity claim. |
| Repository | Bites | Reuse RecordPorts. |
| Factories | Bites | prView needs a full head override. |
| Services and policies | Bites | Keep prSyncPlan authoritative. |
| Events | Inert | |
| Context and kernel | Bites | No runtime client in page/managed.ts. |
| Anti-corruption | Bites | readPrDoc validates prior data. |
| Published language | Bites | Preserve extensions through managed writer. |
| Specification | Inert | |
| Pure functions | Bites | No file reads in local export projection. |

## Amendments

1. Private inspectLocalRecord in runtime/codex/record-status.ts uses the existing local snapshot and pageSummary plus pure localPageEvidence in page/managed.ts with readWritablePlan, recorded PRs and planExport on caller-supplied file texts. Return changed and missing pointers, separate queue evidence and cached tip. No mutation, new dispatch or native probe. Preserve runPageSummary and nativeRecordReader.
2. In plan/pr-sync-send.ts add sendApprovedPr with copied approval scope, injected authorization, pending count, PR, board and managed writer. Reuse writeManagedPrSync through injection. Pin linked open document, number, branch, origin, tip, head, evidence and status-only change. Recheck at publication, fail closed on unknown or pending queue and surface pending work. No replay. Follow runtime/codex/paired-pr-sync.ts:65–85,135–155 without installed dependencies.
3. Keep recon red. Add a positive publication, explicit denial, complete closed evidence, number/head drift, late queue, changed tip and read-only local evidence assertions. Use the guarded fast tier and an isolated file-only Git fixture outside fast discovery where needed.

## Defaults applied

Private source adapters only. Preserve the ordinary legacy synchronization contract per technical.md:32. Keep ledger and registration edits with the serialized owner.

## Forks for you

None.
