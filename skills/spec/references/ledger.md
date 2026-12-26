# Recording lessons

## Ledger entry format

Every ledger entry lives at `ledger/<kind>-<slug>.md` with required frontmatter:

```markdown
---
kind: gotcha | principle | domain | decision | workaround | <free>
applies-to: [general] | [phase 5+] | [phase 6, 7] | [general, load-bearing]
created: <spec-bump.sh --now>
superseded-by: <filename>   # optional — marks this entry as deprecated
---

# <Title>

<body — short, usually 5-30 lines>
```

### `applies-to` grammar

The bracketed value is a comma-separated list of free-form scope tokens. Resume uses it to filter the INDEX and decide which entries apply to the current phase.

- `[general]` — applies to all phases.
- `[phase N]` — exactly one phase.
- `[phase N, M, P]` — enumeration of specific phases.
- `[phase N+]` — phase N and all later phases (forward-open).
- `load-bearing` — composable modifier. When present, the entry is always surfaced regardless of phase filter. Example: `[general, load-bearing]`, `[phase 5+, load-bearing]`.

Pick the **narrowest correct scope** at write time. Use `[general]` only when the learning truly applies to every phase. Use `load-bearing` sparingly — it's for mission-critical knowledge that an agent must see regardless of which phase they're working on.

### INDEX row format

`ledger/INDEX.md` is the warm cache. One row per entry, grouped by kind via section headings:

```markdown
# Ledger Index (layout v1)

## Gotchas
- `gotcha-money-parsing.md` — [general] — parseFloat drops centavos; use strict regex

## Principles
- `principle-no-schema-without-fixtures.md` — [general] — observe real source data before writing transforms

## Domain
- `domain-invoice-line-mapping.md` — [phase 6, 7] — Momence line_item → ticket_type vs class_pass

## Decisions
- `decision-csv-pivot.md` — [phase 8+] — API path abandoned; CSV authoritative

## Workarounds
- `workaround-momence-rate-limit.md` — [phase 6, 7] — sleep 1s between pages until v2 API lands
```

Keep each one-line summary under 80 characters.

### Write discipline

- **Update in place when a near-duplicate exists.** Before creating a new entry, scan INDEX for overlapping scope + kind and edit the existing entry if one fits.
- **Lessons about the codebase go to the project ledger.** Before writing a `[general]` entry, decide whether it is about this feature or about the code any spec might touch: a tool, a framework trap, a CI or deploy behaviour, a test helper. The second kind follows [Project ledger → Write path](#write-path) instead.
- **Timestamp** `created:` with `spec-bump.sh --now` — never by hand.
- **Never delete entries.** A replaced entry gets `superseded-by: <new>`, and its INDEX row ends with `[superseded → <new>]` (``- `decision-a.md` — [phase 3] — old call [superseded → decision-b.md]``). Packs hide a row by that text, never by the field, and the doctor warns when the two disagree. `superseded-by: none` (or `null`, `-`) means live.
- **Append to INDEX whenever a new ledger file is created.** Keep the row format consistent.

## Project ledger

`docs/specs/_ledger/` holds lessons about the codebase that any spec can hit. It is shared by every spec in the repo, including `*/docs/specs/` roots. Names starting with `_` are never specs.

```markdown
---
kind: gotcha | principle | decision | workaround | <free>
paths: [backend/**/db/migration/**]        # globs, relative to the repo root; what the lesson is about
seen-in: [ach-direct-debit, lead-follow-up] # specs that hit it
created: <spec-bump.sh --now>
enforced-by: <path to a check>             # optional; once set, recall stops showing it
---

# <Title: the rule, stated plainly>

<first paragraph: the rule and the fix in 1–3 sentences; recall shows this paragraph>
<then why it bites, with evidence>
```

There is no project `INDEX.md`. Every branch would append to it, and GitHub's PR check ignores `merge=union`, so it conflicted on every spec PR. The lesson files are the index: `grep '^paths:' docs/specs/_ledger/*.md` lists each one with its globs, and `lessons recall <file…>` gives the lessons for given files.

### Write path

1. Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons similar <slug or title words>`.
2. **A listed lesson says the same thing** → `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons add <that entry.md> <spec-name>`. Edit the lesson's body only if you learned something it lacks.
3. **Nothing matches** → write the lesson with the Write tool at `docs/specs/_ledger/<kind>-<slug>.md` (`kind`, the narrowest `paths` you can defend, title, first paragraph), then run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons add <entry.md> <spec-name>`. Pass `--summary "<under 80 chars>"` when the title is longer (it shortens the pointer row).

`lessons add` does the bookkeeping in one validated write: `created:` when missing, the spec in `seen-in`, and the spec ledger's pointer row (``- `docs/specs/_ledger/<entry>.md` — [general] — <summary>``) under the kind's section. It lists close matches without refusing; if one says the same thing, fold the new lesson into it, remove the new file and its pointer row, and run step 2. Don't copy the lesson into the spec ledger.

Without Bun, list `docs/specs/_ledger/` for step 1 (file names are descriptive slugs), then do the bookkeeping by hand: `created:` from `spec-bump.sh --now`, `seen-in`, the pointer row.

### Graduation

A lesson that recurs belongs in code, not prose. Once a project lesson's `seen-in` reaches 3 specs and it has no `enforced-by`, it becomes a graduation candidate (`spec.ts lessons candidates [<spec> | <file…>]`). Create offers a guardrail phase for candidates the new spec touches, and review raises them as a fork. When the guard lands, set `enforced-by:` to its path. The doctor checks that path exists, and recall stops showing the lesson, so the ledger shrinks as the codebase learns.

### Recall

Lessons reach a session in three ways. None of them needs anyone to ask.

- **Before an edit (hook).** Registered by this skill's frontmatter. When Claude is about to Write or Edit a file outside `docs/specs/`, the hook matches the path against every lesson's `paths` and adds up to 3 matching lessons as context. Each lesson is shown once per session. The hook is silent when nothing matches and never blocks an edit.
- **Execute pack.** Lists the lessons that match the files the picked phase names.
- **Prep and review.** Recon agents grep `^paths:` in `docs/specs/_ledger/`; the prior-art reviewer gets `lessons recall` output for the spec's code-map files.
