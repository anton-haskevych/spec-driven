# Writer protection checks for 2.81.0

The public Codex entry still refuses shared operations. This release protects current Claude writes during a transition, checks ownership and attribution before effects, and refreshes board evidence before reporting a safe close. It does not enable a shared execution mode.

## Installed checks

Candidate `7a3bc7a` matched executable revision `sha256:f11ed48a1e3b987859a3bb4fef367c0b24ceee107ec437992a6c056dc205dbf4` on both hosts. The checks used Bun 1.4.4, Claude Code 2.1.346, Codex CLI 0.177.1 and app-server 0.177.3. The disposable installation matched 1,900 archive files. Isolated discovery found 18 skills and four untrusted hooks. Twelve unsupported planning and review requests refused without edits.

Two actual sessions invoked the private installed ownership entry in the same disposable repository. The only remote was a local bare origin.

- Activation refused without restart confirmation and with a mismatched revision. A fresh project with no older jobs accepted confirmation. This checks the confirmation boundary. It cannot verify a person's restart of an older client.
- Claude won the simultaneous take. Codex saw the held workspace lease. A rollback during active work refused. Codex refreshed the observed claim and took over explicitly. Claude's displaced release returned unheld. The new holder verified the replacement on origin and released it. A fresh session then rolled back successfully.
- The installed Claude close check blocked a pending board change. A clean control passed after the harness moved that fixture entry aside. Neither check changed remote refs. Both temporary registrations were removed.

## Separate development evidence

A different private build at `516ac96` carried one file-backed phase from Codex to Claude and back on a disposable board-enabled repository with docs on main. The harness supplied a controlled no-PR response. Both hosts registered and sent the scoped note. The second send encountered divergent history and retained the claim. After comparing the complete parent tree with published main, the same Claude session reconciled the matching ancestry and retried. Codex verified the new note and synchronized main before editing. All three sessions released the phase and ended registration. This exercised private functions with explicit targets. It did not test the public resume or review flow.

Another development build at `3218b9a` created a linked checkout but refused reuse because the host could not establish the launch directories of existing Claude sessions. The test preserved the checkout. Installed reuse and a late resume during cleanup remain open. The narrower release excludes that workspace entry, the cross-host handoff driver and unfinished launch and worker code.

## Remaining gates

Follow the [compatible writer decision](../../ledger/decision-compatible-writers.md). Finish older jobs and restart older spec sessions once. A session loading obsolete code is unsupported. Keep the compatible version while ownership or queued work is uncertain. Repeat all group N scenarios on the package intended for activation. Test joined plans, offline recovery, confirmation and both handoff directions independently before shared execution.
