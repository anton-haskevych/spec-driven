# Phase 2j forwarding recon · 2026-12-12

Rank 7/36 P. INT3 6276b23e, recovery 3ee6e982 on 5f8331b0. Two independent read-only phase-exec reports, routes and fixtures. One wave settled the boundary. References relative to skills/spec/tools, runtime/codex unless specified. Incoming line numbers for writer-pair and writer-host.

## Seam

- installed-selection.ts:18–83 drops writer-host.ts:107–147 preparation twice. writer-pair.ts:201–218 then treats the wrappers as atomic. installation-rpc.ts:27–80 closes its reader when the observer returns. Keep delayed IO inside the callback lifetime.
- paired-operations.ts:35–55,87–119 reads before refresh and consumes a host map inside inventory. Its initial map is empty. Pin only completed rounds using paired-operations-scope.ts:41–61. Preserve installed-restart.ts:25–44 and paired-cleanup.ts:69–109 approval binding.
- cycle-readers.ts:32–78,161–180 consumes a locked step on advance. native-claim-recovery.ts:203–269 reads both hosts directly. writer-relocation.ts:25–59 drops preparation and checks mirrors late. Preserve release and relocation rechecks.
- peer-selection.ts:23–51 reads a peer catalog during selection. peer-selection-proof.ts:49–125 ties a saved selection to a floor, instance, claim and registration. active-capture.ts:238–268,440 also checks the initiating Codex catalog on capture and refresh. managed.ts:157–174 obtains native identity and coverage. These upstream effects need independent consideration.
- paired-page.ts:56–80 is a single-host display. ../claude/paired-progress-entry.ts:73–83 and ../claude/active-handoff-readers.ts:35–47 have separate native startup checks. No live acceptance from these sources.

## Reuse

Use ../writer-participation.ts:45–117 for required jobs, qualified claims, registrations, local paths and receipt membership. writer-project.ts:94–149 owns inventory. writer-pair.ts:121–194 already compares two rounds and checks late participation. Bind timeouts and cloned plain values with existing Bun 1.4.4 AbortSignal, Promise.withResolvers, structuredClone and node:util isDeepStrictEqual. No new package.

## Testing estimate

Start with tests/installed-selection.test.ts:52–104. Supply a required job missing from a complete roster, assert refusal AND empty CLI/RPC traces, then clear and expect two mixed rounds. Run bun run test:fast ./skills/spec/tools/tests/installed-selection.test.ts. Its session-only positive needs actual inventory, as does tests/writer-drained-fixture.ts:67–98. Expect 8–12 cases. Use tests/runtime-claim-factories.ts:9–14, stub-runner.ts:8–55, writer-project.test.ts:46–71,140–164. Test forwarding through typed source seams with fresh lease evidence. Existing cleanup and ownership negatives stop before those methods. Use only fresh disposable Git for repository effects. No installed or historical helpers.

native-claim-recovery.ts is 311 lines with journal IO coupled to discovery. Extract before extending. active-capture.ts is 446 lines, avoid editing this general transport. Incoming writer-host.test.ts is 249 lines and writer-relocation.test.ts is 259. Keep new proofs separate. The Git tripwire cannot detect host calls.
