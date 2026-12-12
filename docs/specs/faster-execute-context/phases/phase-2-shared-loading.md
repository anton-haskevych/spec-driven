---
needs: [1]
pr: A
---

# Phase 2 — Load outstanding context in one batch

**Goal:** Use the coverage report as the shared reading checklist after the correct entry and approval checks.

**Outcome:** Starting directly and returning after confirmation require fewer repeated reads. A changed checkout or newly relevant rule can still trigger another read.

**Files to touch:**
- `skills/spec/execute.md`, `skills/spec/resume.md`, `skills/spec/native-entry.md`
- `skills/spec/tools/tests/skill-wiring.test.ts`, `skills/spec/tools/tests/context-command.test.ts`
- `skills/spec/tools/commands/context.ts`, `skills/spec/tools/context/packs.ts` for the existing orientation inputs and effective status

## Implementation guidance

Follow [the shared procedure](../technical.md#2-one-reading-procedure). Keep the instructions in one place and point both flows to it. Separate obtaining the pack from using it so direct execute reuses a current pack. Preserve manual loading only where already supported. Exercise real plan changes and additional file scope in disposable examples.

Remove the confirmed phase between orientation and loading while another phase is ready. Also try a newly blocked phase and a held phase. Verify no substitute is followed or claimed. Contrast an automatic next pick on a host that permits one. Check both instructions and the resulting sequence of reads and stops in the disposable comparison.

Give native resume two ready phases with the later one bound. Separately, on the managed route, confirm by assent and simulate a claim refusal after a successful load. Neither route may change a bound target. Also change only the record status while the local guide still says active. Exercise a missing closing delimiter and a saved result. Verify the context-only stop before placement or recon and refresh after a tree switch or merge.

Replace duplicate entry prose. Keep wiring tests focused on routing and use a sibling test file if another case would reach the 250-line code limit. Separate those checks from observed workflow behavior.

## Deliverables

- [x] Direct execute uses its supplied pack once. Resume shows orientation and halts until confirmation, then loads exactly the chosen phase. Context-only confirmation starts no implementation.
- [x] Both flows batch independent outstanding reads, including required supplements, without reopening complete unchanged inputs by default. A partial failure keeps successful reads and reports the exact missing source.
- [x] Changed targets, changed plans and newly relevant rules trigger fresh checks. Tests retain parked and stale stops, project overrides, operation permissions and the existing refusal path.
