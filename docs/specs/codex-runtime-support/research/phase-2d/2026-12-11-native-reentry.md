# Native reentry on 2.75.0

Mixed ownership remains blocked. A successful check on one installed package does not constrain another process that still has an earlier package loaded.

## Configured hosts

Source at `3062830` matched the published tree at `703e166`. The disposable Codex installation matched all 1,849 archive files. It exposed 17 skills and four untrusted hooks. Both isolated packages matched revision `sha256:1dd6048fc36c2b050f1137cec2e112f0a0a182426db84a52e22772477caa9473`. Tests used Bun 1.4.4, Claude Code 2.1.346, Codex CLI 0.177.1 and app-server 0.177.3.

- Claude Code first listed 2.72.0. By the ordinary launch tests its user installation reported 2.75.0 with the same fingerprint as the candidate. The explicitly selected copy returned a resume pack before the test added an unsupported writer floor. Fresh and same-session launches then refused, both with the explicit candidate and with ordinary plugin selection. The initialization records and executed command paths agreed. The first tool-free inventory attempt failed argument parsing before launch and was corrected.
- A real Codex root used an explicit isolated installation to open phase 2d at Stage A. On the same thread after the floor changed, the native entry refused. The daemon reported 2.74.0 hook paths on both turns. This tests explicit entry. It does not prove ordinary skill selection after upgrade.
- Both tests used disposable projects. Checkout commits, tracked files and claim absence were verified. The owned Codex root was archived and the isolated packages and marketplace registrations were removed.

## Upgrade and maintenance

Separate disposable CLI tests used scripted responses to observe host selection without asking a model to act. During a 2.72.0 to 2.75.0 update, a loaded Codex app-server kept the old hook paths. Resumed context contained both old and new skill paths. A running Claude client retained its old alias. Fresh entry could select a new path while a linked checkout still had older registration metadata. Neither mixed context nor a listing proves which tool will execute.

The older detached cleanup test reported one merged fixture tree pruned while an unsupported writer floor was present. A later release cannot enforce a check in that process. Treat any possible old worker as an outstanding reservation. Desktop selection, verified process exit, complete maintenance coverage, coordinated races and rollback remain unproved.

## Before activation

Check the executable root and revision on each actual invocation, including resumed and detached work, against the expected source and session generation. Include every linked checkout in the assessment. A project registration is insufficient. A compatible client must refuse when another route cannot be accounted for. If a host cannot prevent an incompatible process from returning, keep shared writes disabled and require review of an enforceable cutover. Never clear reservations, change trust or repair a user's cache to make a test pass.

## Local cleanup regression

On the published source, a local commit made while checking merged PRs left a clean worktree. Cleanup removed that tree and its branch using the earlier head. The regression now verifies both survive. Cleanup rechecks open sessions, claims and the exact unfiltered Git worktree entry immediately before removal, then rechecks occupancy and the branch tip before Git deletes the branch. This reduces the stale preview window. It cannot guarantee exclusion between the final read and the Git operation.
