# PR opening for Fast, reliable commands

## Spec state

Five independently testable code phases, each with its own PR group.
- On a fresh named run the overseer sets `--ship-alone A,B,C,D` before the first worker. E is the only integration lane. Verify the stored layout on resume. With ordinary per-group delivery use A through E individually.
- Start A (1, faster publication) and C (3, worker recovery) together when capacity allows. A owns discovery and connection setup. C owns worker requests and their results. Neither waits for the other.
- B (2, Git readback) follows A's planning fixture edits. D (4, validation) follows the shared fixture and instruction edits in A and B. E (5, progress) follows D's native guide changes. Refresh any changed files from main before finishing a later PR. Keep the integration PR last in a named run.
- Every group preserves the existing shipping mode, holds and approvals. A completed task is not permission to publish a plugin. Keep version changes with the release owner. No deployed-phase edge is required.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Check the actual PR head with its current base. Compare the normal installed baseline with the packaged candidate on the same inputs, including a naturally busy run. Record distributions, avoided calls, failures and side effects as specified in [the measurement contract](technical.md#measurement-and-release).
- [ ] A exercises the packaged author on a disposable origin, cold and repeated selection, changed caller, endpoint replacement, a slow child and delayed pipes. A normal save succeeds once. A real refusal remains a refusal.
- [ ] B verifies exact branch, document and peer commits independently after lost replies. Keep hooks, local work, existing board data and newer edits intact. Count hooks and pushes on overlapping saves. Check branch-only and resolution paths, failed readback and abrupt restart.
- [ ] C verifies one stalled worker beside a healthy peer, old and new assignments, repeated input, a lost reply, transfer and retained claims. Check an independent action while a read stalls, mixed-version peers, delayed resume at capacity and admission after abrupt exit. Use a simulated worker. No live message, claim release or restart as a test.
- [ ] D checks one file and a mixed batch on both hosts, including corrections, moves, deletions, frozen fields and invalid paths. Compare actual outputs and invocation counts.
- [ ] E checks named and table requests with local, cached, queued, unavailable and published data on both hosts. Check implicit Git transport, plan-change notices and state left behind. Preserve protected-reader refusal.
- [ ] Apply the relevant group checks on each PR and all integrated changes on the final candidate. After a separately authorized release, verify installed package agreement and the original caller. Label unobserved live outcomes explicitly.
