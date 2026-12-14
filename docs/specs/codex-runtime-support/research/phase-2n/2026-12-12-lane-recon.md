# Reviewed lane recon · 2026-12-12

Rank 14, 2n, P at d7619434. First wave caller_recon and test_recon independently traced the private caller and the test boundary. Both completed read-only. T means skills/spec/tools. Historical paths below refer to the separately verified interrupted layers.

## Seam

- T/runtime/codex/coordination-request.ts:71–105,146–171 dispatches private requests. No lane producer reaches T/publish/managed-lane.ts. T/publish/managed-handoff.ts:82–86 excludes lanes. Keep legacy commands/merge-back.ts:18–24 separate.
- Historical runtime/codex/lane-request.ts:38–96,113–164 checks the configured actor, own registration and reservation. Historical publish/managed-lane.ts:115–161 previews a tree with exact inputs. T/publish/managed-lane-git.ts:78–94 can fast-forward or author a merge. Check actual new authors without attributing incoming history to this writer.
- Historical untracked runtime/codex/lane-publication.ts:19–25,66–89 trusts an arbitrary list and recomputes a preparation digest after origin moved. T/publish/managed-lane.ts:176–198 can retry an unanswered push. T/publish/managed-handoff.ts:148–165 may create a different docs commit on a retry.

## Reuse

T/runtime/codex/board-invocation.ts:37–97 pins the selected caller and consumes a one-turn question. Use full BoardReaders per board-host.ts:20–39. Follow phase-approval.ts:46–88 and active-capture.ts:409–437 for persisted destinations and native prior decisions. Keep lease, ownership, origin and branch checks in publish/managed-lane*.ts. Playbook/gates.ts:8–16 parses tasks only.

## First red and estimate

Register in T/tests/publish-merge-back.git.test.ts:170 under the existing beforeAll. Run bun test ./skills/spec/tools/tests/publish-merge-back.git.test.ts with isolated file Git. Expect a verified merge-back question through runCoordinationRequest to be blocked today. Use tests/board-command-fixture.ts:63–106 with real board/claim reads from shared-phase-fixture.ts:134–155, and publication-transport.ts:6–32 for counted outages. Test both approval steps, actual checks, exact refs, stale inputs, unreadable outcome and fresh recovery.

No historical test runs. The installed child reaches tests/installed-file-proof-catalogs.ts:140–150 and attempts forbidden discovery. Replace the child and invented gate answers with recorded native observations and actual disposable checks. Historical tests/managed-lane.ts reaches 258 lines, publish/managed-lane.ts 241. Split fixture setup and isolate pure gate and destination rules. The guard at tests/real-git-allowlist.test.ts:32–75 checks registration and construction, not subprocess safety.
