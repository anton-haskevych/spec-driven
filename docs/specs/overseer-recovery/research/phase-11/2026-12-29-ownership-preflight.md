# Findings that change the plan

At the assigned base, commands/crew/spec-branch.ts:100 lists a taken-over branch by suffix before publish/snapshot.ts:64 lists the exact ref. A peer can move it between calls. First test a restart with one exact advertisement and fail on the redundant lookup. Only confirmed absence permits recreation. An outage or bad ancestry must leave the run unstarted.

## Caller trace and ownership

- Clean code and SOLID. crewPass (commands/crew/tick-crew.ts:95) and publish/delivery.ts:88 query the same pending starts. Give the decision to the document store. Keep save-only checks for the start itself.
- Dependency direction. launch/terminal.ts:3 reaches Claude flags through launch/command-line.ts:1. Compose native arguments at the host. Keep shared tab selection usable by rotation.
- Domain. plan/release-request.ts:49 retries a busy read privately. Preserve its protection in the record reader. plan/read-plans.ts:141 and :148 both select a reader. Keep an explicit missing port distinct from a default Git reader.
- Enforcement. tests/runtime-boundaries.test.ts:119 exempts the launch edge. The public imports check at the end uses written literals, while tests/module-graph.ts:19 traverses folded runtime imports. scripts/phase-tests.ts:30 always includes simulation but can skip tests/revision-hosts.test.ts:17 with an unrelated edit.

## Amendments

1. Unify exact branch proof and atomic publication adapters, pending document reads and source selection. Keep deployed readers. Remove host and ad hoc recovery exceptions after checking callers.
2. Tighten Bun and graph checks separately. Use the existing selective gate to catch indirect and semantic regressions with hooks off. Check installed entries, aliases and guides.
3. Reuse the eight-report, delayed handoff and five-worker fixtures to compare observable effects and retain independent evidence.

## Defaults applied

Preserve user-visible commands and stored formats. Use source and fixture observations for comparisons. No hosted trial or timing suite.

## Forks for you

None.
