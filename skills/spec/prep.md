# Prep Mode

Prep is the reconnaissance stage that runs **before** a spec is written. It turns a customer ask into the two things a correct spec is built on:

1. a frozen **product brief** — business truth, no code, ≤30 lines, the contract the recon agents work against;
2. **locked recon findings** — verified, file-referenced codebase ground truth, written to `research/`.

Recon locks the spec along **two lenses**, in order:

- **Lens A — implementation lock:** where the change lives, what to reuse vs build, blast radius, existing tests, safety. *Is this contained and correct?*
- **Lens B — craft lock:** naming and file placement, which test fixtures to reuse vs create, and extraction-for-reuse opportunities. *Will this read like the codebase wrote it, not just work?*

`create.md` then writes the spec from all of it instead of guessing. The point of prep is that no assumption — about correctness *or* craft — ever reaches `technical.md` or a phase plan.

The whole mode has **exactly one hard stop** — right after the product brief is written. Everything before it is conversation; everything after it is reconnaissance that runs to the lock and hands off, no per-wave permission asked.

See `SKILL.md` for layout rules, `product-brief.md` / `research/` semantics, and timestamp discipline.

## The shape

| Stage | You do | Output | Stop? |
|---|---|---|---|
| 0 · Frame | Light, proportional exploration of what's *actually* being asked | — | no — conversational |
| 1 · Align | Agree with the user on the *real* change vs the surface ask | — | no — conversational |
| 2 · Folder + Brief | Create the spec folder + write `product-brief.md` | folder, stub `CLAUDE.md`, `product-brief.md` | **YES — the one hard stop** |
| 3 · Impl recon | Restate the mission, fan out Wave 1 (Lens A) | `research/<date>-wave-1-<slug>.md` | no — fan out immediately |
| 4 · Impl lock | Aim each new wave at the gaps until implementation is locked | one `research/` file per wave | no |
| 5 · Craft lock | One craft-lens wave — naming/placement, fixtures, extraction | `research/<date>-craft-<slug>.md` | no |
| 6 · Lock → create | Confirm both lenses locked; write the spec in this session (`create`) | — | ends here |

## 0. Precondition check

**Spin-off check first.** If this session already works another spec (a `/spec` command for a different name ran here, or you have been executing, reviewing or creating another spec), do not prep inline: follow *Spin-off* below. Prep here only when the user explicitly asks for it in this session.

**Sync first:** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts sync-main` brings the default branch, when this checkout has it, up to origin's (a fast-forward, or a merge over spec-doc commits of its own), so you read today's specs and ledger, not one left behind on an old main; in a worktree it does nothing. Report its line. A `sync-main:` line ending `— run spec.ts resolve-docs` is a docs conflict with origin: resolve it now, as SKILL.md → *Send to origin* step 3 says, then go on. Any other `sync-main:` line (a local edit in the way, origin unreachable) leaves main as it was: put that line first in your report and say the spec files here may be stale. Without Bun, skip it.

**Register the session** once the name is settled, so the sessions executing or reviewing this spec see a prep is under way: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts session register prep <name> --title "prep <name>"` (SKILL.md → *Tools* → Sessions). Its line is the report; `The board is off here` or an unreachable origin means nothing to do, so carry on. A spin-off's fresh session registers the same way.

Resolve the target folder `docs/specs/<name>/` in this order. If board authority or an existing plan is uncertain, preserve the work and stop before writing.

- **Exists as a full spec** (has `progress.md` or `phases/`) → not a prep target. Print `Spec '<name>' already exists at docs/specs/<name>/. Use /spec <name> to resume or /spec <name> review.` and stop.
- **Does not exist** → fresh prep. Start at Stage 0 (Frame). If `docs/specs/_backlog/<name>.md` exists, or the user names an idea from the backlog (a file, or with the board on an idea card: `spec.ts card list`), that idea is the starting ask: read it first and frame from its title and body or quote.
- **Exists, seeded** (has `seed.md`, no `product-brief.md`) → another session spun this spec off. Read `seed.md`, every file under its *Evidence*, and `research/*-wave-0-*.md`. The seed replaces Stages 0–1: state the real change in one sentence, then write the brief (Stage 2.2) from the seed, using the user's quoted words and the recorded decisions rather than re-asking them. Keep the existing stub `CLAUDE.md` (refresh it with `spec-bump.sh <name>`). Stop at 2.3 as usual, listing the seed's *Open questions* under the brief path. After the brief is confirmed, wave 0 counts as recon: Wave 1 aims only at what it left open. `seed.md` stays as the origin record.
- **Research without a brief** → read the saved snapshots and preserve the user's original words and decisions. If an idea also exists, resolve its ownership before proceeding. Draft only the missing brief in Stage 2.2, keep the stub and snapshots intact, and stop at 2.3 for approval.
- **Saved brief** → read it and the snapshots. Report `prep in progress — brief ✓, N research snapshot(s)`. Confirm the exact brief in this session before continuing. Reuse completed research and fill only the gaps. Start at Stage 3 for missing implementation waves, Stage 5 for missing craft findings, or Stage 6 when both lenses are covered. Creation requires a separate decision on the design and phases.

**Explicit saved-idea prep.** The request identifies the source. Recheck the original wording, version, actor and destination before promotion. Ask only about real ambiguity. In the private file pilot select the open idea and write the brief in this same turn. In the separate managed card path, frame the brief from the current uncovered idea and its origin at the selected board revision. This draft grants no coverage, plan or publication rights. Keep the brief stop in §2.3.

## Stage 0 — Frame the ask

Goal: learn what's *actually* being asked before naming anything. Cheap and **proportional** — a one-line ask needs a paragraph of framing; a vague "make X better" may need real exploration.

- Read the relevant project `CLAUDE.md` files for stack, conventions, and vocabulary.
- If the ask is unclear or likely already partly solved, use the project's own tooling if available. Otherwise invoke `spec-driven:explore-waves` (in Codex, read [Explore Waves](../explore-waves/SKILL.md)) with the `spec-prep` lens for **one wave** of 1–2 read-only explorers. Report only what helps frame the ask. Save deep recon for Stage 3 after the brief is confirmed.
- Surface what you found and the **candidate real change** in a few bullets.

This is conversation, not a gate. Do not create any files in this stage.

## Stage 1 — Align on the real change

Through conversation, converge with the user on the change the spec actually encodes — which is often **not** the surface ask. (Worked example: "show teachers the Passes tab" was really "decouple a read-only pass view from the edit-permission gate.")

- State the real change in one sentence and check it back with the user.
- If they correct it, restate until you agree.
- This is the understanding the brief will freeze — get it right here, cheaply, before any folder exists.

No files yet.

## Stage 2 — Folder + product brief  ⛔ the one hard stop

### 2.1 Create the folder

Propose a **kebab-case name for the customer-facing intent**, not the mechanism — name it for what a future person would search (`teacher-pass-visibility`, not `decouple-pass-read-from-write`). On confirmation:

```bash
mkdir -p docs/specs/<name>
```

Get the current timestamp (don't hand-type it):

```bash
bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh --now
```

Write a minimal stub `docs/specs/<name>/CLAUDE.md` so `/spec list` can see the spec and `/spec <name>` can resume prep:

```markdown
---
created: <timestamp from the command above>
updated: <same timestamp>
status: <prep, or the closest value the project allows (SKILL.md → Stage vs. status)>
area: [<best guess from taxonomy>]
domain: [<best guess from taxonomy>]
scope: [<best guess from taxonomy>]
---

# <Feature Name> Spec — prep stage

Reconnaissance in progress. See `product-brief.md` for the business intent and
`research/` for verified codebase findings. `/spec create <name>` writes the spec
body once recon is locked, and finalizes this metadata.
```

`area`/`domain`/`scope` are best-guess at this stage; `create.md` finalizes them. Board off: carry an idea's `priority` and `due` into the stub when prep started from one (board on, they live on the spec's card, below).

**Project playbooks.** With the stub written, run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts playbooks <name>`. If it prints playbooks, they are the project's rules for this kind of work: follow them for the brief and aim recon at what they make load-bearing. Fix the stub's tags first if the wrong playbook (or none) comes back.

**Started from a backlog idea?** Board off: close it now: add `resolution: promoted → docs/specs/<name>/` to its frontmatter and `git mv` it into `docs/specs/_backlog/_closed/` (idea.md → *Close or drop a file*). Run `bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh <name>` any time you re-touch the stub to refresh `updated`.

**The spec's card (board on).** Every spec has a card: the reason for the work, in the asker's words, and the one place its priority and due date are set. With the stub written, give it one, once:

- Started from an idea card: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card cover <id> <name>`, then `card update <id> --commitment asked`.
- Started from an idea file: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card import <slug> --cover <name>`, then move the file as idea.md → *Touching an idea file* says.
- Otherwise: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card add "<one-line title>" --quote "<the user's ask, verbatim>" --app claude-code --cover <name> [--priority p0-p3] [--due YYYY-MM-DD]`.

Print its `card:` line. From here the spec's priority and due date are read from its cards: change them with `card update`, and leave them out of the stub. A refusal (offline, board unreachable) leaves the spec without a card; say so in one line, and its join makes one later from the stub. Board off: nothing here; the stub carries `priority` and `due` as before.

### 2.2 Write the product brief

Create `docs/specs/<name>/product-brief.md`. **Hard rules:**

- **≤ 30 lines of text.** If it runs longer, it's saying too much.
- **No code. No file paths. No engineering vocabulary.** A non-engineer must be able to read it. The recon agents turn it into a technical *how* — they can't do that honestly if the brief already prescribes the how.
- **It is the contract.** Everything the Stage 3 agents verify traces back to a line in here.

Template:

```markdown
# <Feature> — Product Brief

## Who & what
<who asked / who feels the pain> wants <the capability, in plain product terms>.

## Why
<why it matters — the cost of the status quo, the moment it bites>

## What we'll build
<the user-visible outcome, in product language>

## The real change
<one line: the actual shift this requires, stated conceptually — not in code>

## Where it touches (product level)
- <surface / screen / role affected>
- <surface / screen / role affected>

## Out of scope
- <what we are explicitly NOT doing>
```

### 2.3 Stop

For an authorized private Codex planning session, show the saved brief and ask whether it is right. Keep the proposal binding private. Apply corrections to the brief and ask about the revision. Once confirmed, carry the actual decision through research. Offer creation in this session if still undecided. Honor a request to stop after research. Public Codex planning stays gated.

Send the folder first, so a session closed while the user reads the brief loses nothing: commit this spec's folder only (`git add docs/specs/<name>/`, then `git commit -m "[prep] <name>: product brief" -- docs/specs/<name>/`, plus the backlog file 2.1 moved), never a bare `git commit`, since the main checkout often holds another spec's docs or what the user staged. Then send it as SKILL.md → *Send to origin* says and run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <spec-name>`.

Print the brief path, one line, `Folder created (v0.0) and product-brief.md written — review it before I start recon.`, and close-check's sentence (SKILL.md → *Reports*). **Then stop and wait.**

This is the correctness gate — the only one. The user must confirm the brief is right (naming *and* business content) before any recon spends a token. **Read intent, not magic words:** any natural confirmation ("looks good", "yes", "go", "ship it") proceeds; any correction means edit the brief and re-confirm. Do not fan out agents until the human agrees.

## Stage 3 — Implementation recon: mission + Wave 1

Once the brief is confirmed, **do not pause again** — restate, then fan out in the same turn. This is **Lens A**: locating the change and its risks.

### 3.1 Restate the mission (transparency, not a gate)

In your own words, in 3–5 bullets, state what the recon must answer — the engineering unknowns the brief deliberately leaves open. Typically:

- **The seam** — where exactly the change lives (precise files/lines).
- **Reuse vs build** — does a pattern for this already exist? Don't reinvent it.
- **Blast radius** — what else touches the change point; what breaks if it moves.
- **Tests & safety** — what's covered today, what new coverage the change demands.
- Anything the specific brief makes load-bearing (permission plumbing, migrations, data flow, …).

Surface this, then proceed straight into Wave 1 — no confirmation needed.

### 3.2 Fire Wave 1

A **wave** is 2–4 `Agent` calls with `subagent_type: "Explore"`, fired **concurrently in a single message**. Each agent owns **one distinct focus**, matched by logic and complexity — never two agents on the same surface.

Default Wave 1 focuses (adapt to the brief):
- the primary change surface(s),
- a reuse / prior-art audit,
- the blast radius / integration surface.

Each agent's prompt must include the brief as its contract and an output contract:

```
You are read-only reconnaissance for a spec. This product brief is your contract:

<paste the full product-brief.md>

Your focus: <the one thing this agent investigates, and why it matters>.
Search breadth: thorough.
Project lessons: grep '^paths:' in docs/specs/_ledger/ (one line per lesson) and
open the lessons whose paths or names touch your focus. Report any that apply as
gotchas, citing the entry name.

Return file:line-referenced findings only:
- what exists today and where (exact paths + line numbers),
- what is reusable vs what must be built,
- risks, gotchas, and blast radius for this focus.

Do NOT propose a design. Do NOT write or edit code. Findings, not prose — keep it tight.
```

## Stage 4 — Implementation lock: synthesize, lock-check, iterate

### 4.1 Synthesize the wave

When the wave returns, synthesize across its agents: what's now *known*, what reuse exists, what's still *unknown or risky*. Write the synthesis to an immutable research snapshot.

**Overlap check** (once, after the first wave): run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts graph files <the change-surface files the wave found>`. For each open spec it lists, read that spec's `CLAUDE.md` and decide what the relation is: `needs`, `part-of`, `supersedes`, `related`, or none. Record the decisions in the snapshot under `## Neighbors`; `create` turns them into frontmatter. A neighbor that owns part of the change is a scope question for the user, not a silent split. Skip this without Bun.

```bash
mkdir -p docs/specs/<name>/research
date +%F   # the YYYY-MM-DD for the filename and frontmatter
```

Write `docs/specs/<name>/research/<YYYY-MM-DD>-wave-<N>-<slug>.md`:

```markdown
---
date: <YYYY-MM-DD>
wave: <N>
lens: implementation
slug: <slug>
brief: product-brief.md
---

# Recon Wave <N> — <slug>

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

## Verified
<file:line-referenced facts this wave nailed down>

## Reuse
<existing mechanisms/components to extend instead of building>

## Still open
<the critical unknowns that remain — these aim the next wave>
```

These snapshots are immutable (same discipline as `reviews/` — see `SKILL.md`). One file per wave; never edit after writing.

### 4.2 Implementation lock check

List the remaining **critical** unknowns — the ones that would force a guess in `technical.md` or a phase plan. Implementation is **locked** when all of these hold:

- the change seam is located to file:line,
- reuse-vs-build is decided for each mechanism the change needs,
- blast radius is bounded (callers / dependents known),
- the test surface is mapped,
- any brief-specific load-bearing concern (permissions, migrations, security gating) is understood.

Then:

- **Locked** → go to Stage 5 (craft lock).
- **Unknowns remain and wave count < 4** → plan the next wave aimed *only* at those gaps (≤4 agents, same fire-and-synthesize loop). Each wave is targeted by the last synthesis — adaptive, never a fixed plan.
- **Wave 4 done and still open** → stop iterating. Present what's unresolved and let the user decide: authorize a further wave, or proceed to the spec with the risks recorded.

## Stage 5 — Craft lock: make it read like the codebase

Implementation tells you *what* changes and *where*; craft tells you *how to write it* so it's indistinguishable from code the team already wrote. **Proportional** — skip for a trivial one-file change; run it for anything that introduces files, components, hooks, or tests.

### 5.1 Fire the craft wave

One wave, typically 3 `Agent` calls with `subagent_type: "Explore"`, one focus each:

- **Naming & placement** — how the project names files / functions / types and where this *kind* of code lives; the existing "family" the new code joins (export style, structure, idioms). So new files are named and placed to match, not invented.
- **Test conventions & fixtures** — the test patterns, and which fixtures / mocks / factories / helpers to **reuse as-is** vs **create** (and where a new fixture's home is). So the tests match the suite.
- **Extraction-for-reuse** — functions / classes / hooks / components worth **extracting + testing + reusing** on the code this change touches; the bounded-refactor wins — *and* what to explicitly **not** extract, to avoid boiling the ocean.

Each craft agent gets the brief **plus the Lens-A research snapshots** (so it knows the touch-set) + its focus + the same read-only, file-referenced output contract as Stage 3.

### 5.2 Synthesize the craft wave

Write `docs/specs/<name>/research/<YYYY-MM-DD>-craft-<slug>.md` (same immutable format, `lens: craft`). Capture:

- every new file's name + placement, matched to a **named existing exemplar**,
- the reuse-vs-create fixture map,
- extraction opportunities, each with its test cost — and the explicit **don't-extract** list,
- any **craft decisions** the spec should lock (e.g. a component name, dedup-vs-tolerate-duplication). **Record them for `create`'s Decide stage — do not resolve them here.**

### 5.3 Craft lock check

Craft is **locked** when: every new file is named + placed against an exemplar, the fixture reuse-vs-create map is complete, and extraction opportunities are identified (or explicitly none). One craft wave usually suffices; a second is warranted only if the first surfaced a large untouched-convention area.

## Stage 6 — Lock and hand off

Send the recon first, as at the brief stop: `git add docs/specs/<name>/`, `git commit -m "[prep] <name>: recon locked" -- docs/specs/<name>/`, then SKILL.md → *Send to origin* and `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <spec-name>`. Print its sentence after the offer below only when the session stops here; when create follows in this session, create's *After writing* prints it instead.

Present the locked picture — both lenses:

```
Recon locked — <name>
Brief: product-brief.md ✓
Research: <N> implementation snapshot(s) + 1 craft snapshot in research/
Implementation: <3–6 bullets — seam, reuse, blast radius, security/migration notes>
Craft: <2–4 bullets — new files & placement, fixture reuse/create, extraction wins>
Decisions for the spec to lock: <craft decisions surfaced, or "none">
Open risks: <anything unresolved, or "none">
```

Then offer create — a soft offer, not a gate: *"Ready to write the spec? I'll write it here from the brief + research."* If the user confirms, read [create.md](create.md) and follow it **in this session** (its Discover stage loads the brief + research instead of cold-exploring). If they'd rather read the research first, stop.

**Prep and create are one session.** Never launch create, or offer or suggest it, in a new session or tab: the session that ran the recon holds the context create needs, and a large context is not a reason to split (the `spec-driven context:` line doesn't apply here). Split only when the user asks for it in so many words, and then ask once first: *"Do you want me to really do the create separately from this session's context?"* A seeded spec (*Spin-off*) is the same: its prep session also writes the spec.

## Spin-off — a new spec from another spec's session

A session works one spec (SKILL.md → *Session lifecycle*). When it needs a new spec B (prep asked for B here, `create` needs a spec that doesn't exist, or execute/update finds work that is its own spec), it hands B to a fresh session instead of prepping it on a full context. Work that can wait goes to `/spec idea`; spin off what should be prepped now. When the user asks for B ("make a spec for X"), that is not a spin-off: prep and write B here (SKILL.md → *Session lifecycle*).

**Codex boundary.** Public Codex planning remains gated. Never fall back to a Claude terminal. In the private recording workflow, include the sending thread in `from-session` and verify the published seed, inherited findings and waiting edges in the launch question. Use one free, separate author clone. If delivery is uncertain, preserve both reservations and reconcile the original thread. Never resend. Only that fresh author continues with `prep <B>` and the selected skill, then creation in the same session after research and design approval.

1. **Name and check.** Kebab-case name for the intent (Stage 2.1). Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list <key words>`; if an open spec or idea already covers it, point there instead. Without Bun, list `docs/specs/` and `docs/specs/_backlog/`.
2. **Stub.** `mkdir -p docs/specs/<B>` and write the Stage 2.1 stub `CLAUDE.md`, with the body line `Seeded from <A>: see seed.md. /spec prep <B> continues.` and a `related:` entry `- <A>: <what A needs from it>`. Carry `priority`; add `due:` only when A's date really binds B.
3. **Seed.** Write `docs/specs/<B>/seed.md` from the template below, at most 60 lines. It carries what a fresh session can't recover: quote the user, don't paraphrase; name rejected options; point at files, not memories.
4. **Wave 0.** If this session's agents already ran recon that bears on B, write it as `research/<YYYY-MM-DD>-wave-0-<slug>.md`: the Stage 4.1 format with `wave: 0`, `lens: inherited`, `from: <A>`, keeping `file:line` refs and noting what you spot-checked or corrected. Findings only, never the transcript.
5. **Link.** When A waits on B, declare it on A, not in prose: the waiting phase gets the edge with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase set <A> <phase> --needs <its needs>,<B>` (a whole spec resolves before it has phases; SKILL.md → *Plan changes*; without Bun, `needs: [<B>]` in its frontmatter), or A's `CLAUDE.md` gets `needs: [<B>]` when all of A waits. Narrow to `<B>#<N>` once B's phases exist.
6. **Commit** B's folder and A's edge (`[seed] <B>: from <A>`), then send it as SKILL.md → *Send to origin* says (for B), so B's prep session, in a fresh tree or on main, reads the seed. A refusal still standing after it goes to the user as is.
7. **Launch** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch prep <B>`, one per spec; several run side by side. On `launch: run this in a new terminal: …`, or without Bun, give the user the line (`claude -n "<B> prep" "/spec-driven:spec prep <B>"` from the project directory).
8. Tell the user one line per spec (`Seeded <B> — prep running in a new tab`), then return to A's work.

```markdown
---
from: <A, or the journal/incident it came from>
from-session: <$CLAUDE_CODE_SESSION_ID, when set>
created: <spec-bump.sh --now>
---

# <B> — Seed

## Why it branched
<2–3 lines: what in A's work surfaced it>

## In the user's words
> "<verbatim>" (<user>, <date>)

## Decided
- <decision> — chosen <x>, rejected <y> (why) · <user | recommended, unconfirmed>

## What <A> needs
<A's phase N needs …, by <date>; or "nothing, a side discovery">

## Evidence
- `research/<date>-wave-0-<slug>.md` — <what it covers>
- `<path>` § <section or lines> — <why it matters>

## Open questions
- <only what the brief can't be written without>
```

## What this mode does not do

- **Does not write the spec.** Prep produces the brief and the recon; `create.md` writes `design.md` / `technical.md` / phases.
- **Does not plan phases or define pre-PR checks.** That's `create`'s Plan stage and `pr-opening.md`. Prep gathers ground truth; it does not decide the build order.
- **Does not gate the fan-out.** The only hard stop is after the brief. Once it's confirmed, recon runs to the lock without asking permission per wave.
- **Does not let recon agents design or write code.** They are read-only `Explore` agents returning file-referenced findings.
- **Does not resolve craft decisions.** Lens B *surfaces* decisions (component names, dedup-vs-duplicate); `create`'s Decide stage locks them.
- **Does not put code in the brief.** The brief is business truth; the moment it names a file or function, it has overstepped.
- **Does not exceed 4 implementation waves silently.** If the picture won't lock in 4, it surfaces the open risks and hands the decision to the user.
