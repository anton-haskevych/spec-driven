# Restart confirmation and late resume on installed packages

## What the trial proved

The private build at `601ed88` used Codex CLI 0.177.1, app-server 0.177.3 and an isolated Claude Code installation. Both packages had asset revision `sha256:375e243da3347c7625482a0792ea111f8e5ce83b26308c14cdc891efc88fd4f0`. They used the development version 2.84.0 and differ from the public release. The test used a disposable checkout and local bare origin.

A fresh native Codex session selected the installed execute skill. The first command read its actual user message, skill path, session and current turn. It checked the candidate and both catalogs, returned a checkout-specific restart question and left the writer marker absent. A scripted reply in the immediately following native turn confirmed only this new fixture. A new command verified the preceding question, user reply and scope again and created one local generation. No session ID, answer or turn receipt came from command arguments.

A separate fresh root used the existing generation to create and reuse one linked tree. The fixture published a test commit to its local origin. A second root started in the tree and closed. During the removal check that exact session resumed in the same directory after the remote listing. The current writer refused removal. The branch and directory remained. After both sessions closed, a fresh root pruned the fully published tree and rolled back the marker. The checks verified the archive receipts, unchanged test files, absence of claims and removal of the scoped test packages.

## Reproduced limits

The first attempt rejected a genuine root because the daemon left its optional analytics label empty. Root identity now checks the native source and ancestry, rejecting attached, forked or subordinate sessions. A second attempt rejected a directory-backed Claude catalog. A Git-backed marketplace in a disposable Claude configuration provided the required installed copy. Neither refusal created a marker.

The controller routed catalog reads to the isolated installers. Actual sessions, messages, checkout evidence, Git operations and the writer lease used the installed implementation. This proves the two-turn exchange with a scripted fixture reply. It grants no approval for a real checkout. The [competition trial](2026-12-11-native-pair.md) separately covered takeover and displaced release.

## What remains

Keep shared Codex edits off. A changed installation can leave the old marker referring to a missing package. Verify a drained transition to the current pair, preserving reservations on uncertainty. The mixed path must also keep normal Claude work usable. Confirm both behaviors on the integrated release before closing phase 2d.
