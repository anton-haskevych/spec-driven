# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
- `gotcha-unsent-changes-are-asked-four-times.md` — [phase 5, 6, load-bearing] — send first, only the first look asks
- `gotcha-a-later-look-voids-the-earlier-one.md` — [phase 1] — rows are guarded one by one, and no look holds a lease
- `gotcha-ancestry-loop-is-the-folders.md` — [phase 1] — the 70 history checks were folders, not PRs
- `gotcha-numbers-given-again-on-the-way.md` — [phase 6] — save the number, in a new kind
- `gotcha-a-row-does-not-say-everything-about-revise.md` — [phase 6] — several specs, 500 operations and the words are still open [superseded → decision-a-revision-is-saved-as-steps]
- `gotcha-task-numbers-still-change-on-the-way.md` — [phase 6] — later steps of one revision follow it, separate changes do not
- `gotcha-any-refusal-loses-the-new-phase.md` — [phase 6+] — a refused change names its new phases, whatever the reason
- `gotcha-planners-are-loaded-by-every-reader.md` — [phase 6+] — a planner may import no Git, files or hub
- `docs/specs/_ledger/gotcha-a-new-fact-in-the-news-needs-a-new-stamp.md` — [general] — A new fact in the news needs another HEARS stamp
- `docs/specs/_ledger/gotcha-a-profile-under-git-status-blames-everything.md` — [general] — list the programs first, then switch each fix on and off
- `gotcha-an-undone-change-keeps-its-count.md` — [phase 7a+] — rows read inside a change are never kept
- `gotcha-a-late-push-brings-a-claim-back.md` — [phase 7aa+] — no second push for two minutes after one without an answer

## Principles
## Domain
## Decisions
- `decision-an-unsent-claim-stands-in-one-table.md` — [phase 7aa+] — older versions would delete it, forget its give-back or drop its ticks
- `decision-git-is-the-local-one.md` — [phase 7+] — the type lists the words, `remoteGit` and `networkGit` go out, the rule counts helpers by name
- `decision-the-entry-says-where-branches-are-read.md` — [phase 7+] — `listedTips` for a preview, `askedTips` for a start, gone is not unknown
- `decision-waiting-folders-are-read-behind.md` — [phase 6a+] — whoever only shows reads its own folder, one process behind reads the rest
- `decision-only-running-is-remembered.md` — [phase 7a+] — by recorded start, for a minute, never "ended"
- `decision-a-new-plan-is-lost-whole-or-not-at-all.md` — [phase 6a+] — kept by spec name, card made on delivery, a registration names no spec
- `decision-a-revision-is-saved-as-steps.md` — [phase 6+] — ids instead of positions, the request is the marker, strict binding apart from forgiving applying
- `decision-what-arrives-last-counts.md` — [phase 5a, 6, 6a] — both are told, nobody is refused
- `decision-new-phase-files-stay-files.md` — [phase 5, 6] — an empty template needs no delivery of its own
- `decision-doors-of-the-one-way-out.md` — [phase 3+] — hub modules are doors, their waiting calls are caught by name
- `decision-showing-and-starting-ask-different-questions.md` — [phase 4+] — `live` decides a start, `isCurrent` is enough to show and save
- `decision-origins-list-is-not-its-commits.md` — [phase 4+, 6] — `remote_refs` lists, `--bring` fetches, and SCHEMA is 31 here
- `decision-one-set-of-documents.md` — [phase 4+] — read specs through `mainline/load-specs.ts`: main plus edits here

## Workarounds
