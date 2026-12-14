# Rank 40 · phase 2q · pickup recon

Independent caller and fixture reports checked against 8819ea94. Paths below start at skills/spec/tools.

## Seam

Both 22e7ec7b and 6e621674 execute.md §0 skip Stage A on direct execute. Both resume.md Stage B sections wait for a choice, including plain assent, action, reference or an alternative. Discussion stays discussion. Current resume.md:89–100 also distinguishes loading from work and preserves reserved targets.

- runtime/codex/coordination-request.ts:188–194,221–226 reaches managed-request.ts:125–143. Explicit native invocation and implicit managed-target-native.ts:55–114 reach native-pickup.ts:140–210. It matches a literal reply twice and exposes a digest. managed-invocation.ts:120 reads back only the original target.
- phase-dispatch.ts:10–32 and phase-pickup.ts:49–176 perform a second form of the same operation. Orientation does not write an entry there. active-capture.ts:83–97,169–224,382–396 binds adjacent single messages by digest. hooks/managed-feedback.ts:58–78 repeats the phrase check.
- runtime/claude/managed-request.ts:29–84 requires explicit target and independent controller authority. pickup-authority.ts:16–53 binds a typed turn and previous pack. paired-confirm.ts:158–190 and file-bindings.ts:10–18 fence the claim. Review publication has its own separate path in lane J.

## Reuse

Extend request.ts in context for phase grammar, managed-target.ts:121–162 for selection and managed-pickup-plan.ts:105–181 for actual placement, availability and notes. Keep installed-cycle.ts:180–235, cycle-readers.ts:37–95, entry-success.ts:101–140 and managed-entry-intent.ts:79–129 responsible for leases, markers and attempt history. Native execute already uses the active turn. Local pilot and witnessed delivery remain exact and restricted.

## Testing estimate

First red through the registered implicit managed resume case in tests/context-stored-runtime.git.test.ts:127–128, using tests/managed-target-approval.ts:25–40,74–130. Run bun test ./skills/spec/tools/tests/context-stored-runtime.git.test.ts -t 'implicit managed resume'. Expect a natural selection to produce working and one selected claim. The old question refuses it. Use its disposable file origin and recorded socket. Exercise both phases and drift.

High coupling at dispatch, feedback and readback. tests/record-tick.git.test.ts:32–40 already registers phase-bound, direct and interrupted work. shared-phase-fixture.ts:193 hardcodes the answer. Test real transcript evidence separately in claude-pickup-authority.test.ts:51–129. active-capture.ts (446 lines) needs separation, native-pickup.ts (219) needs smaller functions. Avoid expanding tests/native-pickup.ts (263). No tests during recon.
