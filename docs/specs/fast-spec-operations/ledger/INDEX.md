# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per ledger entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

## Gotchas
- `gotcha-git-calls-a-folder-clean-that-is-not.md` — [phase 11+, load-bearing] — ignored files, hidden edits, stderr with exit 0
- `gotcha-a-push-without-hooks-leaves-lfs-files-behind.md` — [phase 10+] — ask whyItStays, only spec.ts push runs hooks
- `gotcha-a-tick-can-know-github-from-two-minutes-ago.md` — [general] — look for what the last look never knew
- `gotcha-places-and-claims-change-hands-apart.md` — [general] — pass places in tests of claim take
- `gotcha-note-a-release-before-the-claim-goes.md` — [general, load-bearing] — else a death in between looks like a lost phase
- `gotcha-close-reads-this-folder-last.md` — [phase 11, load-bearing] — edits are read after the remote was asked
- `gotcha-a-finished-spec-stops-its-crew.md` — [phase 11] — set `done` only when nothing waits for a PR
- `gotcha-what-landed-shows-only-in-the-history.md` — [phase 10, 11] — plan the change on a commit's parent and compare
- `gotcha-a-held-tick-changes-what-people-see.md` — [phase 8, 9, 10, 11, load-bearing] — direct writes compare with plans.published
- `gotcha-a-release-can-overtake-its-own-changes.md` — [phase 8, 10, 11, load-bearing] — a claim goes only after its session's changes left
- `gotcha-one-lease-name-has-one-length.md` — [phase 8+] — a longer one looks like a broken clock and is taken over
- `gotcha-a-closed-tab-still-has-its-place.md` — [phase 8, 9, 11] — look after people's rows before releasing claims
- `gotcha-record-layout-means-two-things.md` — [phase 8] — the board needs a layout name of its own
- `gotcha-min-writer-has-to-be-stored.md` — [phase 8] — only the move raises it, older versions need the old lease
- `gotcha-a-finished-phase-of-a-file-plan-looks-open.md` — [phase 5, 7, 9] — read ended work in the worker's own folder
- `gotcha-run-the-real-commands-once-with-a-fake-claude.md` — [phase 5+] — coordinator and ticks need real processes once
- `gotcha-startup-refuses-when-a-listed-file-is-missing.md` — [general, load-bearing] — startup follows imports, list only what nobody imports
- `gotcha-a-worker-that-ended-can-run-again.md` — [phase 2, 4, 5] — take slot, target and folder again first
- `gotcha-a-run-identity-comes-from-its-file.md` — [phase 4, 5] — use runIdentity, older cross-app runs differ
- `gotcha-catch-up-does-not-move-an-open-folder.md` — [phase 6, 10] — move a folder only through core/fast-forward.ts
- `gotcha-who-stopped-comes-from-record-commits.md` — [phase 7, 9, 10] — session documents are gone after a hand-off
- `gotcha-verify-tests-almost-nothing-for-a-deletion.md` — [general] — run affected unit tests by name, no real Git sweep
- `gotcha-an-unused-export-can-carry-a-live-test.md` — [general] — read the dropped cases, re-point live rules
- `gotcha-a-shared-type-lives-where-code-runs.md` — [phase 5+] — verify fails when live code imports a type from a waiting file
- `gotcha-dead-parameters-hide-behind-live-functions.md` — [general] — Knip misses unused parameters and branches, read the callers
- `docs/specs/_ledger/gotcha-changed-codex-hooks-stop-the-codex-install.md` — [general] — raise a Codex hook change with Anton before merging
- `docs/specs/_ledger/gotcha-claude-bg-resume-can-start-a-copy.md` — [general] — claude --bg --resume copies an idle session, compare the id
- `gotcha-sqlite-facts-the-hub-rests-on.md` — [phase 3+, load-bearing] — files in place, WAL retry, damage anywhere, sync edits
- `gotcha-import-exceptions-must-match-exactly.md` — [general] — fixing a listed import means deleting its line
- `docs/specs/_ledger/gotcha-a-real-crew-test-also-runs-its-coordinator.md` — [general] — own tick and background tick must decide the same
- `gotcha-an-older-copy-looks-like-news.md` — [phase 6+, load-bearing] — compare only what was read after the tick
- `gotcha-commands-can-be-late-too.md` — [phase 5+, load-bearing] — note the newest event before a push
- `gotcha-a-copied-hub-still-names-real-folders.md` — [general, load-bearing] — rewrite common_dir in a copy before rehearsing a move
- `gotcha-a-trial-run-moves-the-crew-files.md` — [general, load-bearing] — rehearse on a copy with a local origin, the guard needs it
- `gotcha-one-status-uses-every-core.md` — [phase 7+] — folders take turns, act only on what was read now
- `gotcha-tests-of-a-command-need-a-round-first.md` — [phase 7+] — use roundFor before and sendHere after a command in tests
- `gotcha-a-new-hub-knows-no-project.md` — [phase 9, 10, 11, load-bearing] — a missing row is not an answer, wait until it was read
- `gotcha-a-green-order-can-miss-what-was-said.md` — [phase 9, 10, 11] — compare what sessions were told with origin
- `gotcha-tests-reach-the-hub.md` — [general] — SPEC_HUB in every process a test starts
- `gotcha-a-running-row-can-be-a-session-that-just-ended.md` — [phase 5, 8, 9] — a message with resume can wake a paused crew's worker
- `docs/specs/_ledger/gotcha-bun-spawn-ignores-later-env-changes.md` — [general] — a child without env misses what the preload set
- `docs/specs/_ledger/gotcha-tests-run-from-the-repo-root.md` — [general] — Run `bun test` from the repo root, with exact files
- `gotcha-an-open-session-is-no-end-and-no-start.md` — [phase 5, 8, 9, 11] — hand-off keeps the row, a fresh wake-up can look ended
- `gotcha-a-worker-is-in-its-own-way.md` — [phase 5, 8] — the second look must leave out the row it checks
- `gotcha-a-failed-start-is-an-event-too.md` — [phase 5, 8] — a pass woken by its own failed start would never stop
- `gotcha-a-look-is-saved-as-it-was-before-the-board.md` — [phase 5, 7, 9] — or a change during the tick is lost
- `gotcha-a-watch-is-passed-on-whole.md` — [phase 5, 7, 9] — a spread freezes its getter, looks go stale
- `gotcha-only-reservations-used-the-crew-lock.md` — [phase 5, 8] — changing commands run side by side, scopes decide nothing [superseded → decision-commands-run-side-by-side.md]
- `gotcha-look-only-at-the-end-in-the-way.md` — [phase 5, 8] — not at all ended rows of a session, or it loses its next phase
- `gotcha-a-move-is-met-half-way.md` — [phase 8] — not moved looks empty, import row by row, looks move nothing
- `gotcha-a-second-look-needs-newer-data.md` — [phase 7+, load-bearing] — confirming a decision needs a read after it
- `gotcha-facts-that-move-without-an-event.md` — [phase 7+] — CI, pushes and GitHub outages leave no trace
- `gotcha-renames-hide-half-of-a-change.md` — [phase 7+] — always --no-renames when moving copies
- `gotcha-a-phase-summary-renders-its-markdown.md` — [phase 7+] — worked out on demand, don't read it for every phase
- `gotcha-one-silent-app-is-not-everybody.md` — [phase 7+] — one unavailable source must not void the others
- `docs/specs/_ledger/gotcha-apple-git-wrapper-doubles-every-call.md` — [general] — On a Mac /usr/bin/git is a wrapper that doubles every call
- `gotcha-the-end-proof-hangs-on-session-end.md` — [phase 11, load-bearing] — whatever ends a session calls `ended()` for the proof
- `gotcha-codex-identity-can-fail-open.md` — [phase 12, load-bearing] — no known session means no ownership check
- `docs/specs/_ledger/gotcha-bun-swallows-a-leading-double-dash.md` — [general] — bun file.ts -- x: the script never sees the --
- `gotcha-a-clean-folder-proves-nothing.md` — [phase 10a, 11, load-bearing] — a copy goes only when each file is accounted for
- `gotcha-the-gate-needs-the-commit.md` — [phase 10a, 11, load-bearing] — each push hands the gate the very commit that leaves
- `gotcha-text-in-a-patch-hides-lines.md` — [phase 10a, load-bearing] — four ways a key hid from the check of a patch
- `gotcha-head-is-not-the-remote.md` — [phase 10, 11, load-bearing] — compare with the remote before anything leaves by itself
- `gotcha-what-git-does-to-a-copied-folder.md` — [phase 10] — staged secrets, silent overwrites, unfinished merges, tags

## Principles
- `principle-delete-with-the-replacement.md` — [general, load-bearing] — a phase ends when the old path and its tests are gone
- `principle-confirmed-and-unsent-stay-apart.md` — [phase 3+, load-bearing] — the visible value is computed from both
- `principle-a-green-simulator-proves-nothing-by-itself.md` — [phase 5, 6, 8, 9, load-bearing] — break each rule, play production code, keep fakes awkward
- `principle-permission-and-fact-are-saved-differently.md` — [phase 5, 8] — only a save that starts work asks for the overseer

## Domain

## Decisions
- `decision-a-commit-is-a-decision.md` — [phase 10a, 11, 12] — unsaved edits are guessed about, commits only checked for known keys
- `decision-finish-judges-steps-by-looking-again.md` — [phase 11, load-bearing] — facts are read again, step output is only printed
- `decision-prune-alone-decides-which-folder-goes.md` — [phase 11, load-bearing] — no table, a background sweep by tick and opening a spec
- `decision-news-compares-state.md` — [phase 9, 10, 11, load-bearing] — add facts to what is compared, not event kinds
- `decision-a-standstill-is-named-by-who-left-last.md` — [phase 10+] — told once needs a name, never its text
- `decision-one-sender-and-rounds-that-only-read.md` — [phase 8+, load-bearing] — markers, the sender's turn, what a round never does
- `decision-a-merge-base-is-kept.md` — [phase 7+] — stored with head and main tip, up to 0.36 s each in CRM
- `decision-a-read-names-its-source.md` — [phase 7+] — hub for showing, origin for releasing, clone for hooks
- `decision-delete-the-pr-hold-code.md` — [phase 1] — PR-hold files go now, commit noted in codex-runtime-support
- `decision-saved-edits-in-every-repository.md` — [phase 10] — public ones too, the secrets filter protects
- `decision-continue-takes-over-a-phase.md` — [phase 10] — a person's word is enough
- `decision-the-app-is-no-reason-to-refuse-a-takeover.md` — [phase 2b, 5] — Codex and Claude crews can swap
- `decision-order-with-overseer-continuity.md` — [phase 5] — that spec waits for this whole one
- `decision-commands-run-side-by-side.md` — [phase 8, 9, 10, 11, load-bearing] — no writer lease, use a hub transaction or lease
- `decision-the-project-says-whether-source-code-may-act.md` — [general, load-bearing] — a network remote means hands off, SPEC_HUB lifts nothing
- `decision-restart-instead-of-bridging.md` — [general, load-bearing] — old versions are stopped, never bridged
- `decision-old-crews-stop-starting-before-they-move.md` — [phase 5, 8] — the manifest moves first, so waiting ends
- `decision-the-coordinator-needs-only-a-lease.md` — [phase 5, 8, 9] — no socket, supervisor or grant any more
- `decision-codex-has-no-permission-lists.md` — [phase 11, 12, load-bearing] — a rule sits beside its action, for both apps
- `decision-the-loser-knows-that-a-phase-is-lost.md` — [phase 10, 11, 12a, load-bearing] — a row here, never the winner's claim

## Workarounds
