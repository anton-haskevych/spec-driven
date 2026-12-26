# One Board — Technical

Paths under `skills/spec/tools/`. See the [implementation survey](research/2026-12-25-wave-1-ideas-specs-and-the-switch.md)
and [review](reviews/2026-12-26-safe-board-migration.md).

## The switch
`playbook/settings.ts`:

| Project | `board.record` | `docs` |
|---|---|---|
| Remote, key missing (with or without a settings file, with or without file plans) | on | `main` |
| `record: off` | off | as written, else `branch` |
| Remote, explicit on, docs omitted or main | on | `main` |
| Explicit `docs: branch`, even with on | off, diagnose the conflict | `branch` |
| No remote | off | as today |

- `loadSettings` and `publishedSettings` use the same function, the second with the remote known to exist.
- Use the Git root to detect origin, including linked trees and nested projects. Invalid board or docs settings keep their diagnostics and never opt a project into migration. Compare both readers for identical inputs. Only published settings authorize shared changes. A temporary outage leaves the selected home unchanged.
- Older versions may still write files. Reconsider new inputs on the next eligible write.
- Needs phase 3's refusal first: with the board on, `execute` joins before its first change.

## A plan that can't be held
Use one pure check before a new join, including crew enrollment and upkeep, and before tidy.
Pass the original Markdown alongside the parsed plan. `parsePhaseLines` drops nested and unlinked boxes.
Account for every real box a move would freeze or remove, even beside a valid phase. Match index rows
to phases and deliverables to tasks by phase, identity or wording and occurrence, preserving ticks,
evidence and deployment state. Ignore examples in fences. Reject missing phase files or unrepresented
work before writing. Identify the file and unmatched work. Leave the entire affected plan intact.

An existing complete joined plan with a stub stays readable on repeat join. For tidy pass the confirmed
plan with its tasks, beyond the filenames currently supplied. Compare the actual proposed removals at
the latest main tip. Preserve newer board progress, holder checks and the existing recovery for tree ticks.
Test mixed linked and unlinked boxes, a missing file, a late phase edit, and a clean repeat.

Compare the ranges and keys tidy actually removes. Include continuations, implicit order, all
`EDGE_KEYS`, approval obligations and PR grouping. Use the join snapshot to distinguish later board
changes from unrepresented file changes. Preserve uncertain content. Test an edge-only change and an
indented condition with unchanged task text. Reuse task matching and the file revision reader.
Include `revision.json` in full and incremental committed reads, raise `FILES_LAYOUT` and test a warm
cache. Preserve IDs, transfers, retired phases, order and version. If history exists but cannot be read,
stop that join as revision preview does.

Before automatic enrollment, use `planWriteProblem`. A frozen checklist or stub without its record
cannot seed a new plan. Preserve deliberate recovery via `record export --unjoin`. Mark the restored
progress file as deliberately exported so unrelated upkeep leaves it alone. Clear that indication on
successful deliberate rejoin. Test the gap before publication and the next unrelated write after it.

## At least one open card per open spec
- `cards/spec-card.ts`: a covering card counts only when it is `open` or `doing`.
- Use effective status from `graph/spec-fields.ts` and `hasFinishedStatus`. Only done, good-enough and abandoned are terminal. Having all phases ticked alone is insufficient. Include prep and file plans.
- Feed the pure `missingSpecCards(view, specs)` the effective specs. Resolve whole, phase and range refs to distinct specs. Extend `specCardSeed` to accept a verified quote from the brief when available. Use a safe title or slug attributed to the spec for generated text. Validate both card and origin. Never silently skip a rejected seed.
- Keep `card close`, `card drop` and `card cover --remove` queueable. Show the pending edit locally without inventing an addressable card. In the sender, re-evaluate the affected specs after the edit against the actual tip and preceding edits. Include each necessary card and its origin in that same commit. Recompute on a race. Supply file and prep facts from outside pure replay. Leave the edit pending if required facts are unavailable.
- Announce only confirmed replacements, including via the next pack or list for a delayed send. Test offline close, another machine taking the next ID or providing coverage, then a follow-up edit. Include multiple specs, a remaining phase ref, a repeated unlink and a rejected seed. Check the other machine's card is unchanged.
- Share the coverage test with prep, creation, join, upgrades, doctor and upkeep. For the last generated whole-spec card, `cards/attention.ts` should point to finishing the still-open spec when all covered work finished. Retain evidence-based closure and warnings for genuine requests. Check close, refresh and finish without a loop.

### Sending a coverage change

Use the same check for a terminal-to-open status change in `spec-status`. For a joined spec,
include the repair with the replayed field change. For a file plan, check after publication.
Retry the check on an unchanged open status. Recheck terminal file specs after a close pushes,
since the two writes can cross. Test a concurrent covering card and a delayed reopen. Preserve existing status conflict checks.

- Keep ordinary saved card edits readable. At the first save that requires the new semantics, use
  the hub's `needsWriter` handover as for based-on notes. Exercise an older active sender handing
  over and an earlier queued close reaching the new sender. Independently authored old-client
  writes on other machines are repaired by upkeep.
- Supply published facts from `sync/sender-ports.ts` to the delivery planner as for `deliveredTick`.
  Keep coverage decisions in `cards/`. A prep card can predate its folder. Use a retryable publication
  wait with no judged record tip for unavailable facts. This preserves same-card order while
  unrelated changes and releases proceed. Exercise
  a main-only change with the record tip unchanged. Distinguish missing evidence from confirmed
  deletion so a vanished spec cannot strand an edit.
- Allow the validated replacement pairs in addition to the underlying edit, only in this operation.
  Test 24 and 25 uncovered specs across the normal 50-op boundary. A size failure must preserve the
  pending edit and explain what remains. Never split it or silently drop it.

## Upkeep: the moves
`plan/board-upkeep.ts` coordinates the move. Start after an eligible changing command passes the
shared writer checks. Follow `sync/look-soon.ts` for background launch and a project lease. Keep
reads, previews, refused commands and board-off projects free of migration. Preserve source-checkout
limits, recheck writer authority before publishing and let a crashed lease expire. Reconsider remaining
work on subsequent writes at most hourly. New main or record inputs can reveal work after a clean pass.

1. Read origin's default branch and the record.
2. **Files:** open top-level Markdown in `_backlog/`. Share the project-relative reference with `card import`. Match a backlog origin, including on ended cards, never an arbitrary mention. Verify the original imported contents before archiving, including previously imported files.
3. **Specs** must be open, eligible file plans accepted by `planJoin`. Skip claims, live sessions, changed pushed branches and dirty local plans. Reuse the all-tree scan from `plan/tidy-holders.ts` once per pass, including trees at main with no new commits. Defer when holders cannot be ruled out. Recheck ownership and source before writing. Test dirty, unreadable and unknown-base trees.
4. **Cards** for open specs without one. Check prep, file plans that stay put and previously joined specs even when no plan moves. In `plan/upkeep-batch.ts`, allocate each repair after the whole joins and keep its origin in the same batch.
5. Use the shared creation planner in `plan/new-spec.ts` across join, crew, plan apply and upkeep. Keep command code out of shared modules. Use `writeRecord` with the join limit of 2,000 ops, allocating distinct IDs at each tip across the batch. Include sources, PRs, questions and notes. Pack whole items only and resume overflow on later passes.
6. Land banners and archives together on the default branch. Use `withoutPaths` from `publish/commit-onto.ts` for removals. Keep the scratch index and project prefix. Write the original file with `resolution: card <id>` and remove its open path in the same commit.
7. On every retry re-read both tips. Finish outstanding banners and archives even when there were no new record writes. Recheck file contents against the snapshot that produced the confirmed record before editing main. Preserve and report a changed or reused path, uncertain match or competing destination. Compare with the original import, so later edits to a card cannot erase the file. Test interruption after each write, a source edit, a mention with the same path and a protected branch.

**Source evidence.** Keep the original relative ref. Bind new imports to the raw source blob before
masking, using immutable evidence in the record commit, readable without changing card or source
schemas. Both import paths write a `Backlog-Blob: <card-id> <blob-id>` trailer for each accepted pair.
Check the commit that added the card and its origin together, including the original source document
version. Compare the raw file with `blobVersion` at each landing. For older card imports compare
the creation title, tags, schedule, occurrence date and original unmasked quote. Never guess from a mutable card or masked text. Test two different
numbers with identical masked output. A doubtful match stays visible without creating another card.

**Names.** The committed document cache excludes closed files. Inventory occupied paths from the
pinned tree with literal, NUL-delimited Git output on each attempt. Reserve names across this batch.
Try the original name, then `-2`, `-3` and so on. The real landing test must preserve both a pre-existing
archive and a second archive created during retry, and leave the checkout and its index untouched.

**Reporting.** Determine remaining work from both refs, including after the default branch rejects a
write. Keep notification state separate. Use confirmed events and the hub's `told_at` pattern to
deliver bounded counts, reasons and confirmed replacement IDs once in the next pack or list. Separate
record success from outstanding file work. Test a delayed send, restart, first read and repeat read.

**Unreadable files.** Recover a title with an unquoted colon from the title line, preserving the body.
Mask bare runs of 10 or more digits in card text only. Keep contact validation on all writes. Skip
and report inputs that still fail validation without blocking other files or exposing private text.

## Words and lists
- `COMMITMENTS` stays; `idea` is read and shown as nothing. `--commitment idea` is accepted and stored as `asked`.
- Preserve both public alias identities in `SUB_COMMANDS` and `ALIASES`. Use one guide resolver for `context/overview.ts`, the package inventory and parity checks. Both names select `card.md` and its real opening. Include both in Codex writing modes. Keep the existing tool command `card` separate from capture. Test both hosts, both alias paths and both mode spellings against the merged workflow-context baseline.
- Apply `isUnranked(card)` to complete records before tag grouping or the table projection in `portfolio/cards.ts`. Compare distinct IDs in board, table, page and `card list --unranked` for promised, assigned, doing, linked, due and multi-tagged cards. Preserve full JSON and filtered results.
- Drop the footer's idea count. Keep unmatched files visible through `remainingFiles` until confirmed, including older writers' additions. Search the complete set before folding. Exercise capture, duplicate lookup, prep and lookup after linking by ID, title and original slug.
- If the board is unavailable on a first or offline read, show local open files in the human list with a coverage-unknown warning. Keep frozen plans unavailable and preserve the JSON error contract. No fallback writes.
- Supply today to card ordering. An overdue card without a priority sorts with p1 in card views. Leave stored priority, `compareSchedule`, spec order and crew ranking unchanged. Check a pair of overdue ready phases.

## Tests
Extend `settings`, `join`, `spec-card`, `backlog-card`, `card-plans`, `portfolio`, `page-model`, `skill-close-wiring`, `workflow-parity`. New: a pure test of the upkeep's choices, one that an interrupted move finishes without doubles, and one real Git case for removing a path on the default branch.
