# Joined close and refill · rank 19 · 3h

Independent Codex explorers caller_recon and release_recon inspected the accepted T and W tree read-only. References below are relative to skills/spec/tools at 26da2599.

## Seam

- codex.ts:15–54 and runtime/codex/entry.ts:64–65 reach joined-crew.ts:40–82 only with private ports. joined-selection.ts:26–42 omits completed phases and uses current HEAD. Reconstruct the original assignment from worker-dispatch.ts:162–196 and the dispatch frame. crew-confirmation.ts:47–75 binds a fresh approval per pass.
- crew-controller-record.ts:34–35 rejects the execute registration needed at crew/managed-worker-question.ts:39–45. crew-registry-read.ts:124–147 pins each reader to one tip. worker-publication.ts:100–124 expects a legacy release and a phase-only diff. An answered worker question also changes the question document.
- release-decision.ts:59–90 saves intent before pushing. commands/handoff-release.ts:67–72,102–119 verifies the child, refs and mirror. worker-trial.ts:72–119 and crew/reservations.ts:170–200 verify the owned process, archive and final readback. crew/crew-line.ts:11–24 accepts abbreviated input.

## Reuse and test estimate

Use crew/managed-wait.ts:8–28, managed-tick.ts:141–159,187–198 and W decisions with real record operations. Use worker-process-fixture.ts:29–45 for process observations. tests/crew-worker-publication.ts:25–79 exercises older managedEnd. The new case needs separate send and release. Reuse the disposable Git, writer and socket setup from tests/crew-joined-start-git.ts:103–147 and crew-joined-socket.ts:32–69. Register via tests/crew-tick.git.test.ts:34. Avoid growth in the 246-line start suite, 249-line worker-observe and 243-line worker-reconnect.

First red in bun test skills/spec/tools/tests/crew-tick.git.test.ts -t 'joined crew command.*refill' should show no notice from a confirmed registered worker with a delegated question. Then check complete handoff, child absence, one archive, zero reservations, fresh scheduling and exactly two distinct sends overall. The separate installed lab is excluded. No tests during recon.
