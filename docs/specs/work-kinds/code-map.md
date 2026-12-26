# Code Map — Work Kinds

Start here for each phase.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/core/work-kind.ts` | Five values and compatibility reads | 1 |
| `skills/spec/tools/core/wait-reasons.ts` | Read and retain explanations for current references | 1 |
| `skills/spec/tools/ready/work-waits.ts` | Validate target kinds and identify unused checks | 1 |
| `skills/spec/tools/plan/wait-graph.ts` | Assemble current file and board waits | 1 |
| `skills/spec/tools/plan/docs/work-proof.ts` | Protect completed tasks and detect new commit requirements | 1 |
| `skills/spec/tools/plan/revision/reasons.ts` | Reconcile redirected explanations | 1 |
| `skills/spec/tools/cards/work-tag.ts` | Reserved tags | 2 |
| `skills/spec/tools/plan/live-rules.ts` | Release evidence per merge | 3 |
| `skills/spec/tools/plan/live-candidates.ts` | Open specs and verified contributions | 3 |
| `skills/spec/tools/pr/release-github.ts` | Exact merge time, PR files and complete workflow lists | 3 |
| `skills/spec/tools/sync/live-policy.ts` | Published settings, changed paths and default branch revision | 3 |
| `skills/spec/tools/sync/release-observe.ts` | Rotate observations and save evidence by SHA | 3 |
| `skills/spec/tools/sync/settle-live.ts` | Apply release policy to every contribution | 3 |
| `skills/spec/tools/plan/ops/confirm-release.ts` | Whole-phase confirmations and per-merge gate evidence | 3 |
| `skills/spec/tools/sync/publish-live.ts` | Guard the direct write for sync and finish | 3 |
| `skills/spec/tools/plan/ops/live.ts` | Publish only current evidence | 3 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/core/spec-state.ts` | File plans | |
| `skills/spec/tools/plan/docs/phase-doc.ts` | Record decoder | |
| `skills/spec/tools/plan/apply.ts` | New draft validation | |
| `skills/spec/tools/plan/new-spec.ts` | Check a fresh draft at the record tip while preserving join and upkeep | |
| `skills/spec/tools/plan/file-obligations.ts` | Preserve open build waits on migration | |
| `skills/spec/tools/plan/join.ts` | File dependencies become stored waits | |
| `skills/spec/tools/plan/ops/tick.ts` | Replay against current obligations | |
| `skills/spec/tools/questions/gate.ts` | Approvals keyed by phase and task | |
| `skills/spec/tools/cards/plans.ts` | Card mutations | |
| `skills/spec/tools/cards/list.ts` | Tag grouping and output | |
| `skills/spec/tools/plan/delivery-history.ts` | What each merge covered | |
| `skills/spec/tools/pr/gh.ts` | PR observations and merge timing | |
| `skills/spec/tools/sync/keep-current.ts` | Writable settlement after refresh | |
| `skills/spec/tools/playbook/settings.ts` | Manual paths and deploy gate | |
| `skills/spec/tools/core/spec-completion.ts` | Whole-spec obligations and open consumers of checks | |
| `skills/spec/tools/close/plan-facts.ts` | Automatic status | |
| `skills/spec/tools/plan/ops/live.ts` | Recheck consumers at publication and retain named follow-ups | |
| `skills/spec/tools/plan/remaining.ts` | Remaining work after delivery or safe close | |
| `skills/spec/tools/cards/attention.ts` | Whole and named coverage for close proposals | |
| `skills/spec/tools/plan/file-obligations.ts` | Keep both linear predecessors when joining | |
| `skills/spec/tools/graph/nodes.ts` | Whole-spec completion | |
| `skills/spec/tools/ready/refs.ts` | Wait resolution | |
| `skills/spec/tools/ready/ready-set.ts` | Implicit predecessors | |
| `skills/spec/tools/context/select-phase.ts` | Interactive pick | |
| `skills/spec/tools/crew/completion.ts` | Crew delivery and ownership | |
| `skills/spec/tools/plan/phase-stage.ts` | Shared stage | |
| `skills/spec/tools/plan/work-left.ts` | Kind order, release waits and summary | |
| `skills/spec/tools/board/no-code.ts` | Follow-up eligibility, claims and blocking reasons | |
| `skills/spec/tools/page/progress.ts` | Card and phase bar counts | |
| `skills/spec/tools/board/lanes.ts` | Visibility after closure | |
| `skills/spec/tools/board/card-rows.ts` | Card progress | |
| `skills/spec/tools/page/phases.ts` | Release display | |
| `skills/spec/tools/plan/revision/approvals.ts` | Direction of approval moves | |
| `skills/spec/tools/plan/revision/transfer.ts` | Redirect wait reasons | |
| `skills/spec/tools/cards/tags.ts` | Ordinary tag writes | |
| `skills/spec/tools/plan/merge-proof.ts` | Eligibility of all-ticked producers | |
| `skills/spec/tools/plan/record-seen-prs.ts` | Repeatable guarded record writes | |
| `skills/spec/tools/commands/finish.ts` | Inferred closure | |
| `skills/spec/references/layout.md` | Phase kinds, approval placement and waits | |
| `skills/spec/tools/doctor/phase-gates.ts` | Approval warnings from file and live tasks | |
| `skills/spec/tools/context/phase-block.ts` | Effective work kind in the execution pack | |
| `skills/spec/tools/plan/revision/view.ts` | Live tasks and legacy code flag for review | |
| `skills/spec/references/specialists.md` | Integration architect’s phase checks | |
| `skills/spec/review.md` | Kind and dependency corrections | |

## External references

The workflow-context change on main moved the phase layout, command examples, drafts and reviewer prompts into `skills/spec/references/{layout,plan-changes,templates,specialists}.md`. Use those locations when implementing phases 1 and 6.
