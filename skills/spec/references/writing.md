# Handoffs, PR checks and research

## in-flight semantics

- **One file per phase:** `in-flight/phase-<id>.md`; a session with no phase (PR gate) writes `in-flight/pr-<group>.md`. A session writes only its own file, so two sessions on one spec never touch the same lines. Sections in one shared file conflicted in a git merge test.
- **Ephemeral pending state only.** Half-wired code, open session questions, "pick up from here" notes, environment state.
- **Overwritten on each handoff.** Not appended to.
- **Deleted at clean boundaries.** Clean boundary = all current-phase sub-checkboxes done AND no staged-but-uncommitted spec changes AND no open questions flagged this session. No file means nothing pending. A note that outlives its phase (a deploy still to do) keeps the file; the doctor warns only once every phase is done.
- **Readers.** The execute pack shows the picked phase's file, its PR group's and a legacy one, and names other phases' files by path; resume shows them all; the doctor checks every one. A pack never cuts a note: one too large to show is named by path, to be read in full before acting.
- **Legacy `in-flight.md`** (one file for the whole spec, from before the split) stays readable everywhere. A handoff moves its own phase's part into its file and deletes the legacy file once nothing pending is left in it.
- **Git is the archive.** Past contents are recoverable from `git log -p -- in-flight/`.
- **On the board** (from record layout 3), a phase's note is its record document's `handoff`, written by `phase note`, and its questions are question documents: every tree's pack reads them there, whatever an in-flight file in that tree says. A spec joined earlier gets its default branch's notes and parks copied over by the next command that writes it. PR-group and legacy notes stay files.

## pr-opening.md semantics

- **The PR-readiness gate — not a phase.** Verification the branch can run, QA, and PR-opening never appear as phases (see [Per-phase entry rules](layout.md#per-phase-entry-rules)); their content lives here.
- **Two sections only:**
  - **Spec state** (< 20 lines) — the suggested PR split (from the phases' `pr:` fields, listed by `spec.ts ready <name>`), one `PR #<n> · <branch>` line per PR, added once by the session that opens it ([execute §10](pr-gate.md)), and pr-babysit's merge records. A joined spec has neither line: its PR documents hold them ([Spec fields on the board](tools/plans.md#spec-fields-on-the-board)). Phases done / left are not hand-written here: `progress.md`, status and the board show them, and a per-session refresh collided between parallel sessions.
  - **Pre-PR checks** — checkboxes scoped to the subprojects the spec touches (derive from `code-map.md`). Ticked before the PR opens: a draft unless project settings say `pr.draft: false`. Never straight to `main`.
- **Project-scoped checks.** The concrete checks depend on which build targets the spec touches. If the project defines canonical checks (a `.claude/` convention, a CI manifest), use those; otherwise default, per touched module, to: tests pass · lint + typecheck/compile · any feature-specific e2e.
- **Scaffolded by create; written at the PR moment.** Not immutable — it's a live gate, edited in place when a PR opens or merges and when pre-PR checks are ticked. A spec without code opens no PR and has no `pr-opening.md`.

## reviews/ and research/ semantics

- **On-demand folders.** Created on first review/research write. Not scaffolded at spec birth.
- **Grouped by phase.** Execute-mode notes live in `research/phase-<N>/` — `YYYY-MM-DD-<chunk>-recon.md`, `YYYY-MM-DD-<chunk>-preflight.md` and `YYYY-MM-DD-<chunk>-council-plan.md`, where `<chunk>` is the chunk's first sub-item id or a short slug. The folder is the index: no INDEX file to keep in sync. Prep and deep-research snapshots stay at the `research/` root. Specs with older flat execute notes keep them where they are — new writes only.
- **Filenames:** `YYYY-MM-DD-<slug>.md`. Slug derived from the dominant theme (e.g., `phase-5-readiness`, `integration-boundaries`). Review slugs are always auto-derived (fallback: `phase-<N>-collegium`); research slugs may be confirmed with the user if ambiguous.
- **Fixed research names**, so every spec's research reads the same:

  | What | Where and name |
  |---|---|
  | Prep implementation wave | `research/YYYY-MM-DD-wave-<N>-<slug>.md` |
  | Prep craft wave (naming, fixtures, extraction) | `research/YYYY-MM-DD-craft-<slug>.md` |
  | Addendum to an earlier wave | `research/YYYY-MM-DD-wave-<N><letter>-<slug>.md` (e.g. `wave-5b`) |
  | Execute recon for a chunk | `research/phase-<N>/YYYY-MM-DD-<chunk>-recon.md` |
  | Execute preflight for a chunk | `research/phase-<N>/YYYY-MM-DD-<chunk>-preflight.md` |
  | Execute persona council for a chunk | `research/phase-<N>/YYYY-MM-DD-<chunk>-council-plan.md` |

  Prep's overlap check is a `## Neighbors` section inside the wave snapshot, not a file of its own.
- **Written once, immutable, never deleted.** The file is the source of record. Do not edit after writing.
- **What a phase needs from research** stands in the phase in short, with a link to the exact section and the reason to open it. Without that a worker treats research as background and may skip it.
- **Extraction step:** after writing a review/research file, distilled actionable findings are copied into the ledger as separate entries; the report itself stays untouched. Review extraction is autonomous — findings are applied to the spec + ledger and committed without prompts (see [review](../review.md)); research extraction may be offered interactively.

## Handoff brain-dump redirection

Handoff reflection is preserved but redirected. Reflection content goes to:

- **Ledger entries** for anything durable:
  - Business decisions / pivots → `ledger/decision-<slug>.md`
  - Hard-won gotchas → `ledger/gotcha-<slug>.md`
  - Standing rules that emerged → `ledger/principle-<slug>.md`
  - Newly understood domain facts → `ledger/domain-<slug>.md`
- **`in-flight/phase-<id>.md`** for ephemeral state only: half-built code, "pick up from here" instructions, open session questions.

Handoff **must not**:
- Append anything to `progress.md` (no handoff blocks, no session logs)
- Forward-cite ledger entries for phase N+1 (that's resume's job at pickup time)
- Read or prepare the next phase's context
