# Phase 11 council on ownership, 2026-12-29

Scope covers recovery across Git, the board, dispatch and normal verification.
The architecture reviewer traced decision ownership and layers through both releases.
The integration reviewer checked maintainability and host dependencies.
The reliability reviewer challenged test independence, readability and cost.
Inputs were the phase, architecture and adjacent preflight. All three reviewed read-only.

## Verdicts

| Question | Architecture | Integration | Reliability |
| --- | --- | --- | --- |
| Does one exact lookup suffice? | Skip inventory too | Verify the exact base | Count every probe and try bad replies |
| Where should effects live? | Share Git execution, keep permissions local | Build Orca arguments in Claude | Keep lease and hook differences |
| What can escape verification? | Folded imports and host replay | Installed dependencies and aliases | A queue draining before the test observes it |

## Adopted

| Change | Evidence at the base |
| --- | --- |
| Defer branch inventory to a new cut, preserve changed-plan refusal and require replacement-free ancestry | All three traced commands/crew/spec-branch.ts:43–62 to crew/spec-branch-start.ts:51–54 |
| Use the same release observation for contents and request. Preserve the authorization reread before opening | Architecture identified discarded seams at crew/read-release-situation.ts:44–51 and commands/crew/release.ts:24,65. crew/open-sealed-release.ts:29 needs a fresh check |
| Share atomic execution and retain caller leases, stop checks, claim settlement and document hooks | Architecture and reliability compared commands/crew/continue.ts:41–48 with plan/revision/publication.ts:76–85 |
| Keep neutral checkout and tab support available to rotation, move native terminal policy to Claude | Integration traced commands/crew/rotate.ts:135 and launch/terminal.ts:16–20,67–69 |
| Combine written and resolved direct edges per module. Require installed, alias and review coverage on unrelated changes | All three checked tests/module-graph.ts:19,39 and scripts/phase-tests.ts:39–47 |
| Control sender and published evidence separately, count actual attempts and reuse five-worker observations | Reliability identified automatic sending at tests/fake-record.ts:117 and existing counters at tests/revision-fixture.ts:69 |

## Not adopted, and why

- Applying private entry restrictions transitively across public APIs would forbid the API's own implementation. Check each edge. Retain transitive checks for capabilities.
- Keep the Git replay in tests/release-contents.git.test.ts:86 outside routine selection per project gates. Exercise the delay with a controlled sender in normal verification.
- Exercise the branch starter at its existing strict runner boundary. start-crew.ts:75 only consumes the result and cannot see the advertised commits.
