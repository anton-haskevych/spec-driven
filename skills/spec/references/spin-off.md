# Spin-off: a new spec from another spec's session

A session works one spec (SKILL.md → *Session lifecycle*). When it needs a new spec B (prep asked for B here, `create` needs a spec that doesn't exist, or execute/update finds work that is its own spec), it hands B to a fresh session instead of prepping it on a full context. Work that can wait goes to `/spec card`; spin off what should be prepped now. When the user asks for B ("make a spec for X"), that is not a spin-off: prep and write B here (SKILL.md → *Session lifecycle*).

1. **Name and check.** Kebab-case name for the intent ([prep §2.1](../prep.md#21-create-the-folder)). Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list <key words>`; if an open spec or card already covers it, point there instead. Without Bun, list `docs/specs/` and `docs/specs/_backlog/`.
2. **Stub.** `mkdir -p docs/specs/<B>` and write prep's §2.1 stub `CLAUDE.md`, with the body line `Seeded from <A>: see seed.md. /spec prep <B> continues.` and a `related:` entry `- <A>: <what A needs from it>`. Carry `priority`; add `due:` only when A's date really binds B.
3. **Seed.** Follow prep's §2.1 card step for B before sending the folder. Write `docs/specs/<B>/seed.md` from the template below, at most 60 lines. It carries what a fresh session can't recover: quote the user, don't paraphrase; keep corrections in order; name rejected options; point at files, not memories. The next step sends it to everyone who can read the repository: quote only what they may see, sum up the rest safely and say that something is left out.
4. **Wave 0.** If this session's agents already ran recon that bears on B, write it as `research/<YYYY-MM-DD>-wave-0-<slug>.md`: the [prep §4.1](../prep.md#41-synthesize-the-wave) format with `wave: 0`, `lens: inherited`, `from: <A>`, keeping `file:line` refs and noting what you spot-checked or corrected. Findings only, never the transcript.
5. **Link.** When A waits on B, declare it on A, not in prose: the waiting phase gets the edge with `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase set <A> <phase> --needs <its needs>,<B>` (a whole spec resolves before it has phases; [Plan changes](plan-changes.md); without Bun, `needs: [<B>]` in its frontmatter), or A's `CLAUDE.md` gets `needs: [<B>]` when all of A waits. Narrow to `<B>#<N>` once B's phases exist.
6. **Commit** B's folder and A's edge (`[seed] <B>: from <A>`), then send it as [*Send to origin*](send.md) says for B, passing each changed file in A with `--also <path>` when the edge lives in files, so B's prep session, in a fresh tree or on main, reads the seed. A refusal still standing after it goes to the user as is.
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
> "<verbatim, technical requests and later corrections too>" (<user>, <date>)

## Decided
- <decision> — chosen <x>, rejected <y> (why) · <user | recommended, unconfirmed>
- <limit> — covers <exactly what>, not <what someone could mistake it for>

## What <A> needs
<A's phase N needs …, by <date>; or "nothing, a side discovery">

## Evidence
- `research/<date>-wave-0-<slug>.md` — <what it covers>
- `<path>` § <section or lines> — <why it matters>
- <finding no file holds> — <source, date, conditions, how sure>

## Open questions
- <only what the brief can't be written without>
```
