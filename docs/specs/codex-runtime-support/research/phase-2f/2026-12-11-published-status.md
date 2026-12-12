# Checking what the other host can see

The 2.84.0 candidate at `ceed9c4` exposes `status <spec> [phase] --published` on Claude Code and Codex. It identifies the published branch and commit, reports claims and excludes unpublished edits. An unavailable origin or unresolved board changes can prevent a current answer. Ordinary status retains its existing behavior.

## Installed evidence

The isolated Codex and Claude installations matched the same archive of 1,950 files. The shared asset revision was `sha256:6ab1ec123dec4deffca2465634c2ad3fe059e94bac5395583cb630e43c02e6ec`. The installer discovered 18 skills and four untrusted test hooks. The trial used Codex CLI 0.177.1 with app-server 0.177.3 and Claude Code 2.1.346.

A fresh Codex session ran the installed status alias by absolute path. Claude used the installed inline plugin and the main context command. Each requested phase 2 in a disposable file-backed checkout with an unsent title change and a local Git attribute hiding progress from archives. They returned identical tables with the published title and origin commit. The local edit, checked-out commit, branch tips, remote refs and outbox stayed unchanged. The Codex session was archived and both scoped installations and marketplaces were removed.

## Other checks and limits

Disposable Git tests cover stale and advanced feature branches, moving remote tips, replacement objects, export attributes and redirected fetch destinations. Separate runner tests distinguish successful commands and ordinary failures from actual timeouts.

The trial covered the published read. It did not activate shared Codex edits, establish automatic hook delivery, or prove every board and handoff operation on installed clients. Keep the paired-writer and handoff gates open until those scenarios pass.
