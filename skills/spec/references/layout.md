# Spec layout reference (layout v1)

## File tree

```
docs/specs/<name>/
├── CLAUDE.md                                   # metadata + routing
├── seed.md                                     # origin record when spun off from another session (prep.md → Spin-off)
├── product-brief.md                            # stable reference — business intent (≤30 lines, no code); by prep
├── design.md                                   # stable reference — problem, UX, decisions
├── technical.md                                # stable reference — contracts, architecture
├── progress.md                                 # thin index: phase list + top-level checkboxes + pointers
├── pr-opening.md                               # PR-readiness gate: spec state + pre-PR checks (not a phase)
├── code-map.md                                 # load-bearing files inventory (scaffolded empty)
├── in-flight/                                  # ephemeral pending work, one file per phase (on-demand; by handoff)
│   ├── phase-<id>.md                           #   one session's notes for its phase
│   └── pr-<group>.md                           #   a session with no phase (PR gate)
├── phases/                                     # parent folder for all per-phase content
│   ├── phase-1-<slug>.md                       #   flat file — default shape for small phases
│   ├── phase-2-<slug>.md
│   └── phase-N-<slug>/                         #   folder — complex phase with supplementary files
│       ├── plan.md                             #     main phase plan (mirrors the flat-file role)
│       └── <descriptive-name>.md               #     supplementary files added as needed
├── reviews/                                    # on-demand; dated YYYY-MM-DD-<slug>.md; immutable
├── research/                                   # on-demand; immutable
│   ├── YYYY-MM-DD-<slug>.md                    #   prep recon waves + deep research (root)
│   └── phase-<N>/                              #   per-chunk execute notes for phase N
│       ├── YYYY-MM-DD-<chunk>-recon.md
│       ├── YYYY-MM-DD-<chunk>-preflight.md
│       └── YYYY-MM-DD-<chunk>-council-plan.md
└── ledger/                                     # forward-propagating learnings
    ├── INDEX.md                                # warm cache: one row per entry with [applies-to] tag
    └── <kind>-<slug>.md                        # free-form kinds: gotcha, principle, domain, decision, workaround, …
```

## Artifact purposes

| Artifact | Kind | Purpose |
|---|---|---|
| `CLAUDE.md` | stable | Metadata frontmatter + file index + relationship to code |
| `product-brief.md` | stable | Business intent — who/what/why, the real change, out of scope. ≤30 lines, no code. Written by prep; the contract recon agents work against |
| `seed.md` | stable | Handover from the session that spun this spec off: the user's words, decisions, what the parent needs, evidence. Read by prep; then kept as the origin record |
| `design.md` | stable | Problem, decisions table, UX flows, wireframes |
| `technical.md` | stable | API contracts, data models, architecture |
| `progress.md` | small | Thin index of phases; top-level checkboxes; pointers into `phases/` |
| `pr-opening.md` | small | PR-readiness gate — spec state (<20 lines) + pre-PR checks scoped to touched subprojects. Not a phase |
| `code-map.md` | small | Load-bearing files this spec depends on or introduces |
| `in-flight/phase-<id>.md` | ephemeral | One phase's pending state; overwritten by that phase's handoff, deleted at a clean boundary |
| `phases/phase-*.md` (flat) | small-to-medium | Per-phase plan + sub-checkboxes + guidance |
| `phases/phase-*/plan.md` (folder) | small-to-medium | Same as flat, for phases with supplementary files |
| `phases/phase-*/<supplementary>.md` | on-demand | Tier sub-plans, wireframes, fixture notes, scratch |
| `reviews/*.md` | on-demand, immutable | Collegium review snapshots; never edited |
| `research/*.md` | on-demand, immutable | Deep-research and prep recon-wave snapshots; never edited |
| `research/phase-<N>/*.md` | on-demand, immutable | Per-chunk execute recon, preflight and council notes for phase N; never edited |
| `ledger/INDEX.md` | warm cache | One row per ledger entry with `[applies-to]` tag + one-line summary |
| `ledger/<kind>-*.md` | forward-propagating | Durable learnings tagged by phase scope |

## progress.md rules

- **Thin index only.** Phase list, top-level checkbox per phase, short pointer to each phase entry inside `phases/`.
- **Pointer format reflects phase shape:**
  - Flat-file phase: `phases/phase-1-canonical-schema.md`
  - Folder-shape phase: `phases/phase-8-csv-import/plan.md` (always points at `plan.md` inside the folder)
- **Sample shape:**
  ```
  ## Phases
  - [ ] Phase 1 — Canonical schema → `phases/phase-1-canonical-schema.md`
  - [x] Phase 2 — Migration runner → `phases/phase-2-migration-runner.md`
  - [ ] Phase 8 — CSV import → `phases/phase-8-csv-import/plan.md`
  ```
- **Forbidden content in progress.md:**
  - Session logs
  - Handoff brain-dump blocks
  - Gotchas / dead ends / open questions
  - Decision tables
  - Detailed sub-checkboxes
  - Implementation guidance prose
- If any of the above would otherwise be written here, redirect:
  - Durable learnings (cross-phase) → `ledger/<kind>-<slug>.md`
  - Phase-local guidance + sub-checkboxes → the phase entry inside `phases/`
  - Ephemeral mid-session state → `in-flight/phase-<id>.md`
- A phase top-level box flips to `[x]` only when all sub-checkboxes in its phase entry are checked.
- **On the board** (a joined spec), the phase list and its boxes live in the record. `progress.md` stays as a stub: the title, the `On the board since` banner and the manual read line ([Plan changes](plan-changes.md)). Routing and *Preconditions* still tell a spec from a prep folder by that file, so it never goes away. `plan apply` writes it for a new spec and `join --tidy` cuts a joined spec's list down to it.

## Per-phase entry rules

- **Every phase has its own entry from birth.** Scaffolded at create time, one per planned phase, inside `phases/`.
- **Default shape: flat file** — `phases/phase-<N>-<slug>.md`. Holds phase goal, dependencies, files to touch, implementation guidance, sub-checkboxes, and any phase-local notes that don't forward-propagate.
- **Folder shape** — `phases/phase-<N>-<slug>/` with `plan.md` inside — for phases that need supplementary files (tier breakdowns, sub-plans, ASCII diagrams, fixture notes). Can be chosen at birth when complexity is known, or promoted from flat file later.
- **Promotion path (flat → folder):** when a flat phase file outgrows its scale, offer promotion. Move the flat file's content into `phases/phase-<N>-<slug>/plan.md` and delete the old flat file. Update the pointer in `progress.md`. User confirms before promotion.
- **No reverse demotion.** Folder-shape phases stay folders. A rare manual revert is possible but not automated.
- **Supplementary files inside a phase folder are NOT read by default.** Only `plan.md` is the entry point. If a supplementary file holds critical context, `plan.md` must explicitly link to it so resume picks it up.
- **Slugs must be unique across phases.** Agent proposes slugs and asks the user when two are similar.
- **Ids never change or disappear.** New phases come from `spec.ts phase add` (next integer, or `--after 7` → `7a`); `phase split` keeps the original id and adds lettered parts. Phase lines in `progress.md` are top-level only: a nested `- [ ] Phase …` line is invisible to the tools, and the doctor warns about it.
- **Give each phase a [work kind](#work-kinds).** Size each code task to one tested commit. Tick non-code deliverables with evidence such as a link, date or file.
- **Keep branch checks with the work.** Run local tests, Playwright and previews with the implementation or at PR opening. Opening a PR is never a phase.
- **Record ordering edges** in the phase file's frontmatter ([Phase edges](#phase-edges)). Never hand-write "parallelizable with"; it is computed.
- **On the board**, a phase's tasks, edges, PR group and deployed day live in its record document; the phase file keeps the goal, Outcome, guidance, files to touch and notes, with one sentence where the Deliverables were. Task ids are `<phase>.<n>` and stay with a task that moves.

## Work kinds

Choose exactly one kind per phase by its result. Every task inherits it. Separate different kinds even when the same person does both. Link them only where one needs the other.

| `work` | Result |
|---|---|
| `design` | A draft, picture or mockup to agree before building |
| `code` | A tested change to the repository |
| `setup` | An account, data, a switch or a manual release |
| `check` | One observation that decides what to build next |
| `ask` | Someone answers a question or receives a message |

Write `code: true` for `work: code` and `code: false` for the other four. Read an absent or unknown `work` through `code`. Sort legacy no-code work by its deliverables when editing or reviewing it. Approvals belong only in design or setup. A kind alone never grants approval.

### When a check earns a phase

Name one observation, who records it, the possible answers and what a later phase builds differently for each. That phase must explicitly wait for the check. A new plan refuses an unused check and the doctor flags existing ones.

If only a release exposes the answer, give the check `needs-merged` or `needs-deployed` on the shipping code. A release wait alone never justifies a phase. For routine release confirmation the [babysitter](../babysit.md#3-merge-and-report) looks once after merge.

Never plan elapsed time, a count of clean runs or repeated monitoring. If ongoing detection is itself the agreed goal, build a test or alert as code.

### Which phase waits

For every new or changed wait, ask what the consumer cannot build without the result. When code or design needs setup, a check or an answer, use `needs` and put the specific input or decision in `why` under the exact reference, including any spec name or range. Drop the wait if the answer changes nothing. Recheck consumers when a target changes kind.

If only the release depends on the result, put the wait on the setup phase that releases or activates the work. Leave the build free to proceed. Only shipping code can satisfy a new merge or deployment wait. Separate mixed ranges into ordinary and release waits.

## Phase edges

Each phase file starts with frontmatter that holds only hard constraints:

```yaml
---
needs: [3, competitions-content-publishing-safety#2]  # must be ticked first; local ids, spec#phase or a whole spec
needs-merged: [1]           # its work must be proven merged on the default branch, not just ticked
needs-deployed: [2]         # must be ticked and deployed (e.g. blue/green rollout)
same-files-as: [5]          # no logical dependency, but edits the same files: lands after 5, not alongside
pr: B                       # PR group; pr-opening.md's split comes from these (code phases only)
due: 2026-10-15             # optional; only for a real date
work: code
code: true
why: { "3": "CSV headers for the importer" }  # if phase 3 supplies the sample
playbook: growth            # optional; adds a project playbook to this phase's execute pack
cloud: false                # optional; needs a deploy, a tunnel or a person's computer, so no cloud worker gets it
---
```

- **Keep the kinds separate.** A logic dependency is `needs`. "Wait for the merge" is `needs-merged`: a green, held or closed PR does not end it, and the board records the proof itself when the PR merges. "Wait for the deploy" is `needs-deployed`. "Both touch `UserController.java`" is `same-files-as`, which is not a dependency. Soft preferences ("nicer if 5 lands first") stay as prose in the body.
- **Write `needs: []` for a phase with no dependencies.** Without declared edges, a phase follows the previous phase in a linear plan or all earlier phases in a partially declared plan. For design and code, skip setup, check and ask when inferring predecessors. Explicit waits and file conflicts still count.
- [Place and explain each wait](#which-phase-waits) on the phase that uses its result.
- **Deployed in files** is a marker right after the pointer on the ticked phase line in `progress.md`: ``- [x] Phase 2 — Aggregate → `phases/…` · deployed 2026-09-20``. `update` adds it with `spec.ts phase deployed` once the user confirms the deploy.
- **Parallelism is computed.** `spec.ts ready <name>` prints the ready set, the waiting phases with reasons, and the PR groups. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts ready <name> --order` prints the build order instead, read-only: batches that run side by side, the longest chain, the lanes (PR groups, ship-alone ones marked), `Ships alone?` suggestions, phases with no lane, same-files pairs and what waits on other specs.
- **A whole spec** (`needs: [gift-cards]`) works even before that spec has phases, e.g. a spec still in prep: the phase waits until the spec is finished (status `done`, `good-enough` or `abandoned`, or every phase finished). Joined code must also be live for inferred completion. Once its phases exist, narrow the ref to `<spec>#<phase>` when only part of it is needed.
- **Gates.** Pair `gate: design` on `work: design` with a task such as `- [ ] Gate: owner approves the mockup`. Make implementation wait for design via `needs`. Put `gate: outward` on `work: setup` with a `Gate:` task before the authorized publication, send or deployment. Keep approvals out of code, check and ask. The doctor warns about a `Gate:` box in explicit `work: code`. Preserve legacy gates until safely revised.
- **On the board** the edges are fields of the phase's record document (`needs` always written out, even when empty), set with `phase set`; the deployed marker is its `deployed` day. Writable refresh sets it after release, or `phase deployed` records a person’s confirmation of the whole phase. The record holds `why` alongside the waits. The frontmatter keeps `work`, `gate`, `code`, `cloud`, `due`, `playbook` and `shape`. `cloud: false` is only read there, from the default branch for a crew.
- **Checks.** The doctor and the spec-file check flag references that don't resolve, `needs` cycles, an unknown `gate:` kind (error) and a gated phase with no `Gate:` item (warning).

## Priority, due dates and owners

A spec's `CLAUDE.md` may carry `priority: p0 | p1 | p2 | p3` (`p0` is the most urgent; cards and tags use the same scale) and `due: YYYY-MM-DD`; a phase file may carry `due:`. All optional, and only set when someone actually decided them. With the board on, a spec's priority and due date come from the open cards that cover it (the best priority, the earliest day; `card update` changes them), and `CLAUDE.md`'s only count while no card covers the spec or it is joined but not yet upgraded to record layout 4. The list view sorts by them, the status table shows an open phase's due day, and the doctor warns when a date has passed on unfinished work. A spec's `CLAUDE.md` may carry `owner: <name>`, set only on someone's word ("that's mine", "assign this to Taras") through `spec.ts owner`, never by hand and never to the spec's creator: a spec ships with no owner, and no owner means anyone may take it. Phases and backlog ideas carry no owner. The board marks an owned ready row `(<owner>)` and a malformed owner `(owner?)`. A spec's `CLAUDE.md` may also carry `focus: must | should | could`, its band in the team's focus set ([list.md](../list.md) → *Focus*); `spec.ts focus` writes it, never a hand edit. A 2.37.0 number reads as `should`, and the doctor warns.

## Backlog

`docs/specs/_backlog/<slug>.md` holds ideas that don't deserve a spec yet: `title`, optional `tags`, `priority`, `due`, and under 120 words of body. [idea.md](../idea.md) captures, closes and drops them; `prep` promotes one into a spec. Ended ideas move to `_backlog/_closed/` with a `resolution:` line. The spec-file check validates both folders.

With the board on, a new idea is a card with `commitment: idea` instead ([Cards](tools/board.md#cards)). Existing files stay and are listed beside the cards; each becomes a card (`card import`) the next time it is touched, and the list hides a file a card came from.

## Relations between specs

Specs form a graph. The spec that depends on, belongs to, or replaces another one declares the link in its `CLAUDE.md` frontmatter. The other side never writes it: needed-by, children and superseded-by are computed.

```yaml
part-of: directory-accounts                          # parent or umbrella spec (at most one)
needs: [competitions-content-publishing-safety#1-2]  # must land first; whole spec or phases
supersedes: [directory-front-doors#4-5]              # this spec replaces that work
related:                                             # anything else, with a one-line why
  - organizer-profile-redesign: owns the brand page visuals
```

- **References** are `<spec>` or `<spec>#<phase>`. `<phase>` is an exact phase id (`2b-pre`) or a numeric range (`4-5`, which includes `4a`). A bare `<spec>` may name a spec with no phases yet; it stays open until that spec is finished.
- **Four types only.** Prose may still explain a relation, but the frontmatter entry is what counts.
- **An umbrella** is a spec whose children declare `part-of` it. Nesting needs nothing more.
- **When the other side's work moves** (a phase dissolved, split or renamed), update the declaring spec's reference. The doctor flags references that no longer resolve.

**Lifecycle.** `status:` says where a spec is in life (taxonomy → *status*). Two optional one-line notes say the rest:

- **How a spec ended.** `done` shipped; `good-enough` shipped its main part, leftovers went to the backlog; `abandoned` didn't ship. When another spec took the work, that spec declares `supersedes: [x]` and x reads "superseded by" it; otherwise x carries `dropped: "<one-line why>"`. The doctor warns on an abandoned spec with neither, and on `dropped:` anywhere else.
- **`stale: "<what is out of date>"`** flags an open spec whose text no longer matches the code or decisions while work remains. It is health, not a status: the board offers its review in place of its phases, the packs print a `Stale:` line, and the review that re-plans it deletes the line. The doctor warns on `stale:` on a finished spec.

Claude reads the graph through `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts graph …`. The user never calls it.

- `graph <name>`: links in both directions, which `needs` are still open ("Blocked by"), and undeclared overlaps (open specs whose `code-map.md` lists the same files).
- `graph files <path…>`: which specs' code-maps list these files. Prep uses it to find neighbors.
- `graph suggest <name>`: specs this spec mentions in prose without declaring a relation.

The graph appears in the resume and execute packs. Review uses it to load neighbors, and the doctor and spec-file check validate it.

## On-demand creation rules

| Artifact | Scaffolded at spec birth? |
|---|---|
| `CLAUDE.md` | yes |
| `design.md` | yes |
| `technical.md` | yes |
| `progress.md` | yes |
| `pr-opening.md` | yes — by `create` (scaffolded with the pre-PR checks) |
| `code-map.md` | yes (empty table with header) |
| `phases/` | yes |
| `phases/phase-<N>-<slug>.md` or `phases/phase-<N>-<slug>/plan.md` | yes — one per planned phase |
| `ledger/` | yes |
| `ledger/INDEX.md` | yes (header only) |
| `seed.md` | no — written by another spec's session when it spins this one off |
| `product-brief.md` | no — created by `prep` before the spec body exists |
| `in-flight/phase-<id>.md` | no — created by handoff when its phase has pending state |
| `reviews/` | no — created on first review write |
| `research/` | no — created on first research/recon write (deep research, `prep` waves, or `execute` phase recon) |
| `research/phase-<N>/` | no — created by the first `execute` recon or preflight note for phase N |
| Phase folder supplementary files | no — added during execution when needed |
| Individual `ledger/*.md` entries | no — created during update/handoff when a learning emerges |

## When the folder doesn't match this layout

If `docs/specs/<name>/ledger/INDEX.md` is absent, the spec predates this layout. Do not improvise — read [legacy-layout.md](../legacy-layout.md) for the detection rule, the no-migration policy, and the per-mode fallbacks. Nothing in that file applies to specs that have a ledger.
