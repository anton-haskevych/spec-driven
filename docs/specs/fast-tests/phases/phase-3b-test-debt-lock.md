---
needs: [3]
pr: B
---

# Phase 3b — Lock existing costs and generate the cleanup checklist

**Goal:** Block new expensive patterns before cleanup starts and give agents one ranked worklist.

**Outcome:** New costs in an already exempt file become visible. The main risks are false matches and slowing down the fast suite.

**Files to touch:**
- `tests/real-git/{allowlist,scan,repo-builds,fast-tier,tripwire}.ts` and `tests/real-git-allowlist.test.ts`
- The scanner, comparison tests, checklist generator and checked-in `test-debt.lock.json` described in [technical §1](../technical.md#1-lock-and-checklist)
- Repo paths `.github/workflows/plugin-metadata.yml`, `docs/specs/_playbook/gates.md` and the existing test-quality guidance

## Implementation guidance

Start on the implementation base. Confirm the shipped tripwire, suffix checks and real/fake contracts still run. Use the [December audit](../research/2026-12-14-test-costs.md) as a calibration sample. Explain changes since that snapshot. Generate the initial baseline from the unmodified source tree and compare the first change against it. Never seed it from the PR being judged.

Integrate the comparison with the normal checks. A source finding and a measured cost answer different questions. Keep timing and uncertain matches visible without making ordinary machine noise fail a test. The draft full scan took about four seconds, longer than the fast-suite target. Avoid reparsing the full tree in each local run.

## Deliverables

- [ ] Capture comparable normal-command baselines for local fast, local full and CI full, including known failures, setup cost and any missing evidence. Start longer measurements alongside independent work.
- [ ] Extend the existing ast-grep scan to cover setup inside exempt files, shared factories, package copies and inspections, process starts, delayed responses and disabled tests. Separate blocking and advisory findings.
- [ ] Check the live multiset against the proposed lock and the trusted base. Prove a same-file addition, duplicate, equal-count swap, stale or missing entry, malformed lock and self-approved lock change fail. Prove movement, comments, harmless callback edits and legitimate pruning pass.
- [ ] Generate a ranked agent checklist with stable identities, source anchors, caller, impact, evidence and decisions. Verify a rescan retains notes and checkmarks, drops resolved items and cannot authorize growth.
- [ ] Show one indirect runtime regression behind an unchanged call site, keep the Git tripwire armed and verify changed-source checks against a full CI scan. Report the cost of the guard itself.

## Phase-local notes

The original allowlist remains authoritative for real-Git file classification. Reconcile per-file setup exemptions only once the replacement catches the original failing fixtures.

Record the baseline failure separately from guard regressions. Phase 3c owns the two-row recovery investigation. An unchanged pre-existing failure can be recorded as baseline evidence for 3b without marking the group's pre-PR gate green.

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
