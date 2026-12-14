# Phase 2l recon · rank 12/36 · group P

One parallel phase-exec wave at INT9 b552a626. Independent Codex explorers seam and fixtures completed static source, tools and test recon. I verified the following in skills/spec/tools. No test execution.

## Seam

- commands/managed-pickup.ts:150–159 refuses divergent main docs before orientation and skips branch sync. runtime/codex/native-pickup.ts:157–166 asks to publish an ancestry sync. sync-entry.ts:51–108 and commands/managed-sync.ts:89–149 reserve, send, release and reorient on identical trees. Neither answer nor temporary claim approves conflict text.
- commands/resolve-docs.ts:25–46 and publish/resolve-docs-sides.ts:13–29 keep branch docs on the PR and isolate a main snapshot. Legacy publish/resolve-docs.ts:50–89,107–119 auto-sends, resets or removes trees. Keep that separate. See safe-to-close/ledger/decision-docs-conflict-resolved-on-main.md:7–22.
- runtime/codex/phase-binding.ts:47–58 only admits main. Use the lower held execution receipt common to both policies at managed-entry.ts:60–82 and entry-recovery.ts:21–40. entry-success.ts:101–140 verifies the accepted 2k ready marker. native-update.ts:31–56 checks completion and a fresh decision. Dispatch and installed binding stay closed per phase-2k/2026-12-12-int9-results.md:8–20.

## Reuse

runtime/managed-edit.ts:40–87 owns the lease, writer, claim lock, registration and current plan. managed-edit-checks.ts:41–57 allows a range of branch tips. Pin exact observed tips too. commands/managed-pickup.ts:102–122 checks real files against blobs. publish/managed-sync.ts:16–29,42–62 checks clean checkout, history and merge trees. publish/snapshot.ts:75–95 and commit-onto.ts:7–23 isolate docs and use a scratch index. core/merge-tree.ts:8–18 identifies conflicts. Use Git and Bun 1.4.4 with supplied readers. No new dependency.

## Test estimate

Moderate. First expose the gap on actual diverging docs in tests/sync-entry.ts with tests/managed-entry.ts:34–91 typed ports. Run GIT_ALLOW_PROTOCOL=file bun test ./skills/spec/tools/tests/claims-live.git.test.ts -t 'managed docs conflict'. Expect the sync refusal to identify the exact unresolved path. Then prove explicit approved local recovery on both policies with stale replies, moved refs, independent changes and dropped receipts. Capture every send. Keep helper registration within dedicated tests/sync-entry.ts:34 (111 lines). tests/managed-sync.ts (235), tests/managed-entry.ts (229) and claims-live.git.test.ts (313) stay unchanged. Git helper isolation at tests/git-repo.ts:6–19,38–40,80–104 needs a Git-only wrapper and canned gh. No live readers. Real Git allowlist tests/real-git-allowlist.test.ts:32–84 and tripwire.ts:4–18 exclude Git cases from fast. tests/codex-recovery-assets.test.ts:14–34 checks lazy dependencies. Separate pure decision tests and disposable Git proof. No changes to registration or filters.
