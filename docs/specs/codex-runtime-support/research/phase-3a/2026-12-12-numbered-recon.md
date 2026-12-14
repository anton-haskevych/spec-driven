# Phase 3a numbered execution recon, 2026-12-12

Rank 4/36, R, 032416c5306d688ceab7b56c54ea761f914878d6. Both prerequisites checked, no parked note, two open tasks. Verified 176 paths and hashes against the controller snapshot. One phase-exec wave, independent read-only Codex explorers /root/contracts and /root/fixtures completed. I verified the findings below in skills/spec/tools. No tests during recon.

## Seam

- launch/routing.ts:41–73,84–147 binds displayed numbers across reranks and checks caller, owner, fetched board, exact phase, branch and assignment. It deduplicates checkout paths and resolves qualified sources. launch/request.ts:22–24 checks lexical spelling. Physical identity and the lease belong at placement (trees/managed-state.ts:57–59,127–142).
- launch/numbered-menu.ts:28–56,80–96,139–181 binds an entire issued menu to the handoff and saves one sent bit. launch/numbered-choice.ts:28–44 preserves the preview host. Do not reinterpret the signed menu or expand installed approvals. An acknowledged row may disappear before a retry.
- launch/continuation-entry.ts:19–36,69–99,141–188 couples dispatch to both native adapters and Git. It rechecks inside workspace callbacks but a recorder need not call them. A thrown send loses row and tail. No operation can continue the unattempted suffix with prior evidence. launch/interactive-request.ts:126–164 and interactive-hold.ts:238–247 use literal host dependencies and inspect id. numbered-preview.ts:73–85 calls previewSelections. Preserve those contracts.

## Reuse

- Reuse routeContinuations, selectInstallation, checkedWorkspace, InteractiveRequest and matchesInstallation (launch/interactive.ts:19–55,126–130). Keep PR handling, all-row preview and managed reservations. launch/managed-terminal.ts:64–89 tracks attempts. runtime/codex/interactive-receiver.ts:103–147 can return a bare refusal after an attempt. No id alone proves nothing. launch/numbered-pair-status.ts:26–36 retains private cloned state.
- tests/continuation-fixture.ts:24–58 and continuation-entry.test.ts:9–35 supply typed rows, caller, mutable approval, stub runner and fake native clients. Bun 1.4.4, strict ESNext, structuredClone, Set, node:util equality and bun:test suffice. See package.json:5–13 and tsconfig.json:2–14.

## Testing estimate

First test in tests/continuation-entry.test.ts with a typed recording operation and existing fixture. Select two numbers, acknowledge the first and lose the second reply. Expect exactly two ordered requests with first receipt and second uncertainty retained. Current entry cannot call that recorder and tries pending Git via the nonforwarding stub. Run bun test ./skills/spec/tools/tests/continuation-entry.test.ts. Follow with unsent-only recovery and revoked authority.
Routing, menu and entry are 147, 182 and 189 lines. Fast files are 178, 68 and 123. Avoid expanding tests/continuation-entry-cases.ts (246) or numbered-menu-cases.ts (474), registered together with unrelated cases in tests/crew-launch.git.test.ts:143–146. No adapter change needing a real repository. No extra wave needed. Remaining gap is integration with actual phase 3 delivery, separately gated by pr-opening.md:40.
