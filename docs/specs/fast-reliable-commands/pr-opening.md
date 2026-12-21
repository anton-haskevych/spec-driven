# PR opening for Fast, reliable commands

## Spec state

Five independently testable code phases, each with its own PR group.
- On a fresh named run the overseer sets `--ship-alone A,B,C,D` before the first worker. E is the only integration lane. Verify the stored layout on resume. With ordinary per-group delivery use A through E individually.
- Start A (1, faster publication) and C (3, worker recovery) together when capacity allows. A owns discovery and connection setup. C owns worker requests and their results. Neither waits for the other.
- B (2, Git readback) follows A's planning fixture edits. After A and B, board plan v2 allows D (4, validation) and E (5, progress) to run together. D owns batch validation and doctor sections in the shared guides. E owns local progress, status and list sections. Keep each group’s code-map entries separate. Refresh any changed files from main before finishing a later PR. Keep the integration PR last in a named run.
- Every group preserves the existing shipping mode, holds and approvals. A completed task is not permission to publish a plugin. Keep version changes with the release owner. No deployed-phase edge is required.

## Pre-PR checks

- [ ] gate: pre-pr

## Coverage during implementation

Use the relevant cases below to choose focused tests. Reuse existing results. Longer fault replays and
[performance comparisons](technical.md#measurement-and-release) are separate from the routine gate.
Keep the implementation tasks on the board and report any unverified outcomes in the handoff.

- A exercises the packaged author on a disposable origin, cold and repeated selection, changed caller, endpoint replacement, a slow child and delayed pipes. A normal save succeeds once. A real refusal remains a refusal.
- B verifies exact branch, document and peer commits independently after lost replies. Keep hooks, local work, existing board data and newer edits intact. Count hooks and pushes on overlapping saves. Check branch-only and resolution paths, failed readback and abrupt restart.
- C verifies one stalled worker beside a healthy peer, old and new assignments, repeated input, a lost reply, transfer and retained claims. Check an independent action while a read stalls, mixed-version peers, delayed resume at capacity and admission after abrupt exit. Use a simulated worker. No live message, claim release or restart as a test.
- D checks one file and a mixed batch on both hosts, including corrections, moves, deletions, frozen fields and invalid paths. Compare actual outputs and invocation counts.
- E checks named and table requests with local, cached, queued, unavailable and published data on both hosts. Check implicit Git transport, plan-change notices and state left behind. Preserve protected-reader refusal.

After a separately authorized release, verify installed package agreement and the original caller. Label unobserved live outcomes explicitly.
