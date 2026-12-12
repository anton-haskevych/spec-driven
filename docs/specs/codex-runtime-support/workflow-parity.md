# Required workflow parity

Baseline for this revision is plugin 2.70.4 at `6e62167`. Match the actual release again before shipping. Each row names its owning phases and the behavior both hosts must demonstrate. All current-host rows are pending until their checks pass. No feature cuts, changes of authority or regressions in Claude.

The [November installed pilot](research/phase-2/2026-11-09-final-combined-acceptance.md) proved isolated execution, parallel recon, explicit recall and correction, local handoff and confirmed fresh resume on 0.167.0. It closed 2. Phase 2a repeated the isolated cycle on 0.177.1 with a temporary candidate. See the [installed acceptance](research/phase-2a/2026-12-11-installed-local-cycle.md) for the exact revision and remaining limits.

PR #63 shipped the [2.71.0 release](research/phase-4/2026-12-11-release-2.71.0.md). See [installed observation and feedback](research/phase-2b/2026-12-11-installed-observation-and-feedback.md) for local 2b and 4c evidence, including the optional version 3 board footer warnings.

The [2.73.0 checks](research/phase-4d/2026-12-11-release-2.73.0.md) cover installed local pickup and source identity. [2.76.0](research/phase-6/2026-12-11-release-2.76.0.md) protects existing cleanup and queued writes. The later [private cycle](research/phase-4b/2026-12-11-installed-local-cycle.md) covers isolated planning and review on a separate build. Use the [compatible writer and restart policy](ledger/decision-compatible-writers.md) for current group N acceptance.

[2.78.0](research/phase-2d/2026-12-11-release-2.78.0.md) tested cooperative ownership with supplied session evidence. [2.79.0](research/phase-6/2026-12-11-release-2.79.0.md) tested cleanup, board answers and close checks. These results leave installed mixed ownership, shared publication and end-to-end review pending.

[2.86.0](research/phase-2d/2026-12-12-release-2.86.0.md) passed the installed ownership and restart checks. Later [private installed trials](research/phase-6/2026-12-12-installed-workflows.md) cover the local planning cycle, joined progress and Codex worktree placement. A [shared plan trial](research/phase-2e/2026-12-12-two-host-edits.md) confirmed attribution in both directions after changing a task. The public shared editing gate remains closed.

## Public modes

Compare with the dispatcher in `skills/spec/SKILL.md`. Each mode owns one `skills/spec-<mode>/SKILL.md` alias on both hosts and the alias inherits the mode's phases. Local delivery includes only the effects permitted by the [entry contract](technical.md#entry-and-permissions).

| Mode | Phases | Required behavior |
|---|---|---|
| idea | 2e, 4a | Capture, close, drop and promote from files or cards with correct origin and coverage |
| prep | 4a, 4b, 3a | Product brief, research waves, overlap checks, approval stops, seed and inherited evidence |
| create | 2e, 4a, 4b | Stay in prep session, create a valid file or board plan, publish as authorized, invite fresh review |
| review | 4b, 3a | Fresh author-independent council then five reviewers, synthesis, genuine forks, immutable findings, scoped changes and commit |
| resume | 2a, 4, 4d, 2f | Explicit or inferred target, Stage A halt, confirmed Stage B, scoped pack, handoff and ledger |
| execute | 2a, 4, 4c, 4d, 2d, 2f | Direct entry, placement, claims, recon, preflight, council, TDD, checks, commits, progress and stop rules |
| update | 2a, 4d, 2e, 2f | Task and phase state, code map and lessons reach the authoritative location |
| handoff | 2a, 4d, 2f, 3a | Reflection, in-flight note, doctor, publication, release, safe cleanup, close report and next work |
| status | 2b, 4, 2f | Phase, task, dependency, work and delivery status for both storage forms |
| list | 2b, 2e | Lanes, backlog, person, owner and focus filters, ranking, text and JSON |
| babysit | 3a, 3c | Interactive and unattended exact-head checks, fixes, review, hold or authorized merge, deploy waits and close-out |
| oversee-crew | 3b, 3c | Board and single-spec operation, lanes, worker and babysitter caps, parking, rotation, restart and completion |

## Command families

Compare each entry in `skills/spec/tools/spec.ts` COMMANDS with this table. Every command belongs to one row. Shared tools retain their implementations, with native invocation and regression tests in the listed phases.

| Commands | Phases | Evidence |
|---|---|---|
| `context` | 2a, 2b, 4, 2f | One verified source snapshot, correct inference, scoped references and no unsupported suggestions |
| `doctor`, `lessons` | 2a, 4c | Explicit and automatic recall, per-file correction and full validation |
| `graph`, `ready`, `gates`, `playbooks`, `settings` | 4, 4a, 2f | Relations, readiness, gates, project precedence and both plan layouts |
| `board`, `list` | 2b, 2c, 2e | Observation without publication, correct attribution and separately authorized PR updates |
| `session` | 2c, 2e | Registration, stamps and end by source and session ID |
| `claim`, `trees` | 2d, 2f | Local and remote ownership, placement, setup, busy refusal, release, takeover and guarded prune |
| `phase` | 2a, 2e, 2f | Local progress, shared edits, dependencies, task evidence and parking |
| `record`, `join`, `plan` | 2e | Join and tidy, apply, upgrade, export, unjoin, queued work and conflict handling |
| `card`, `question`, `page` | 2e, 3c | Card lifecycle, answers and parking, page and JSON views, no browser launch from unattended work |
| `focus`, `owner`, `ship`, `spec-status` | 2e, 2f | Correct fields, permissions, offline handling and explicit user intent |
| `push`, `publish-docs`, `sync-main`, `resolve-docs`, `merge-back`, `close-check` | 2f | Scoped sends, docs conflicts, interrupted recovery, accurate local and remote close state |
| `launch` | 4d, 4b, 3, 3a, 3b | Exclusive fresh sessions, normal terminals, runtime inheritance and override, owned background starts |
| `pr` | 2e, 2f, 3a, 3c | PR records, exact head, checks, review holds, approvals and permitted merges |
| `crew` | 3b, 3c | Reservations, roster, wait, check, tick, control and verified close-out |

## Packaged personas and skills

| Name | Phases | Required behavior |
|---|---|---|
| `spec` | 4 | Route the actual request and load project guidance |
| `explore-waves` | 4a, 4b, 4d | Run read-only exploration on request, frame unclear prep asks and inspect the selected code chunk before preflight |
| `phase-preflight`, `persona-council` | 4d, 4b | Preserve execution checks and independent review |
| `structural-principles`, `code-quality-review` | 4b | Apply project rules and the code quality lens |
| `principal-engineer`, `integration-architect`, `adversarial-tester`, `prior-art-reviewer`, `code-quality-reviewer` | 4b | Run all five review lenses separately |
| `debugger`, `deep-research-analyst` | 4b | Preserve specialist delegation and overrides |

## Hook registrations

Claude skill hooks live in the main skill's frontmatter. Claude plugin hooks use `hooks/hooks.json`. Codex routes events through its own `codex-hooks/hooks.json`. These assignments describe coverage requirements. Installed delivery and trust need separate proof.

| Scope and event | Phases | Required behavior |
|---|---|---|
| `skill/PreToolUse` | 4c | Recall lessons and detect changed plans |
| `skill/PostToolUse` | 4c | Validate written files and check the context budget |
| `claude/PostToolUse`, `claude/Stop` | 4c | Track spec writes and warn about unsaved work |
| `codex/PreToolUse`, `codex/PostToolUse` | 4c | Route patch feedback and context checks in scope |
| `codex/Stop`, `codex/SessionEnd` | 4c | Keep warnings and session cleanup separate |

## Cross-mode contracts

| Behavior | Phases | Required proof |
|---|---|---|
| Native installation and upgrades | 2a, 4c, 6 | Loaded revision, actual host versions, native trust and fresh pickup after cache eviction |
| Aliases, project guidance and overrides | 4, 4a | Real request, tools, skills, taxonomy, playbooks, existing ledgers and journal locations |
| Seven agents | 4b | Principal engineer, integration architect, adversarial tester, prior-art reviewer, code-quality reviewer, debugger and deep research analyst with project overrides |
| Hooks | 4c | Trusted recall, plan changes, patch validation, context budget, spec writes and unsaved-work warning, correct scope and deduplication |
| Ordinary sessions | Every binding | Claude-only setups work, plain sessions avoid heavy checks and unrelated context |
| Shared identity and transition | 2c, 2d, 3b | Equal IDs, unavailable sources, one-time restart, compatible entry and resume, rollback, live and unknown work protected |
| Cross-host handoff | 2f, 4b | Existing specs in both directions, interrupted send, concurrent claims and clean recovery at 2f. Include planning and review at 4b without changing authority |
| Launch and worker control | 3–3c | Numeric replies, spin-offs, busy refusal, restart, lost replies, owned turn, child cleanup and later user continuation |
| Release drift | Each PR, consolidated in 6 | Tested host scope, exact executed assets, real results and explicit gaps. Missing native evidence remains pending |

## December 12 evidence

[2.85.0](research/phase-2d/2026-12-12-release-2.85.0.md) verified host comparison, protected orientation and rollback after drain. [Private installed trials](research/phase-2f/2026-12-12-joined-pickup.md) covered joined notes in both directions and a confirmed task update. Shared activation and the remaining matrix scenarios are pending.
