# Phase 2 preflight

## Findings that change the plan

- tools/commands/launch.ts:80–89 already accepts equals options. An argv test alone misses the expansion hazard in native-entry.md:31. Pass an actual shell example through the sender.
- review.md:67,204,270 permits gaps, waits for every report and supplies unconditional credits. tools/tests/workflow-parity.test.ts:123–135 checks headings only. Verify a missing report separately from the successful run.
- native-entry.md:18,55 conflicts on the command prefix. tools/runtime/codex/invocation.ts:30–40 drops the hold on a bare command. babysit.md:54–70 and §4 distinguish an interrupted wait from an explicit stop that released its claim.

## House rules and design

Keep role wording with the pure prompt producers. The transport and host adapters already preserve the assignment. The group target in tools/crew/prepare-worker.ts:74 and the launch request own different facts. A setting alone cannot describe the approval or hold of a particular launch. Keep mode resolution in babysit.md. No new type, persistence, parser or orchestration. The existing long guides are prose. Keep changes local.

## Amendments

1. Use one sender rule, preserve plain Claude launches and cover actual Codex word boundaries.
2. Keep registration and council decisions ahead of specialists. Credit only returned reports in the immutable file and in both accounts of the result.
3. Test the held request through launch ports, including the Claude file body. Keep historical assignment assertions. Reuse rotation and handoff tests. Do not rewrite the worker transport.

## Defaults applied

Use the existing phase and group distinction for role instructions. Exercise the candidate in an isolated source checkout.

## Forks for you

None.
