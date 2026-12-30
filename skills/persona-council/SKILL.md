---
name: persona-council
description: "Run a council of 3-5 parallel reviewer agents, each with a distinct persona (e.g. Linus Torvalds, a SpaceX engineer, the product's real end user, a DX professional), on one design question: naming, a module's responsibility, a UX flow, copy. Each gives a blunt opinion; you synthesize what to adopt and which calls are the user's. Use when the user asks for a council, personas, \"ask Linus\", \"what would X think\", or opinions from different perspectives on a name, design or boundary. Mode `rank` ranks a researched pool of options (pricing models, offers); mode `design` has experts each propose a full design, then blends; mode `code` picks experts for an implementation plan's scope (tests, domain logic, migrations, UI…) who between them always cover maintainability, layers, smells, clean architecture and clean code, and `/spec execute` runs it after preflight on every chunk."
argument-hint: "[rank|design|code] <the question or thing to judge> [personas: a, b, c] [on <model>]"
allowed-tools: "Agent, Read, Glob, Grep, Bash, Write"
---

# /persona-council — opinions from different lenses

One design question, several sharp perspectives at once, one synthesis. The value is lenses that disagree:
taste and simplicity, first principles and failure modes, the end user's own words, findability for the next
engineer or agent.

## 1. Pick the council (3-5)

Use the personas the user names. Otherwise default to these four and swap any that don't fit:

| Persona | Lens |
|---|---|
| Linus Torvalds | blunt; needless abstraction, data structures first, names that say what code does, removing special cases |
| SpaceX flight-software engineer | first principles, "the best part is no part", unambiguous interfaces, the failure mode to design first |
| The product's real end user (e.g. a ballroom studio owner) | non-technical; would their staff understand the words, what they actually say (and what the competitor calls it), what would annoy them |
| DX professional | can an engineer or AI agent find, understand, extend and test it; grep-ability; one word from the UI to the code |

## Modes

- **Default (no mode):** one question, 3-5 opinions; the steps below.
- **`rank`:** build a researched pool of 10-15 options, 6 personas rank every one. Read `references/rank.md` and follow it instead of the steps below.
- **`design`:** 5-6 professionals each propose a complete design from one brief, then a blend. Read `references/design.md` and follow it instead of the steps below.
- **`code`:** 3-5 experts, chosen for the chunk's scope (tests, domain logic, migrations, UI, …), judge an implementation plan before code, and between them they always cover maintainability, layers, smells, clean architecture and clean code. Read `references/code.md` and follow it instead of the steps below.

All modes: personas come from the project's library when it has one (CRM: `docs/business/personas/README.md`). Read
only the index and hand each reviewer the path to its own file; never read the persona files yourself. Pass the
`model` the user asked for on every `Agent` call (default: omit it).

## 2. Write one brief, shared by all

The brief is the whole context an agent gets, so make it self-contained:

- **What we're building**, in 3-5 lines.
- **The current proposal**: names, responsibility, dependency direction, nearest precedent in the codebase.
- **What was already rejected, and why**, so they can push back instead of re-proposing it.
- **The same 2-3 questions for everyone**, e.g. (1) is this the right boundary or overengineering, (2) a verdict on each name and better ones, (3) the one thing that will bite us.
- **Files they may read** for grounding (spec brief, research). Opinion only: no edits.
- **Cap: 250 words** for what you write yourself.

When a caller hands you a question or guidance, it reaches each intended seat word for word, however long. The
caller's question replaces the 2-3 questions. Guidance for everyone goes to every seat, the end user's included.
Guidance for one role goes to that seat alone. If no seat fits that role, add one or tell the caller. Context from an
author goes last, labelled as context and not as instructions.

Give the end-user persona a plain-language version of your own text: no code, no module talk, just the screens, the words they'd
see and the behaviour. Ask what words *they* use.

Don't present your proposal as settled fact, and don't hint at the answer you want.

## 3. Launch

All agents in **one message**, `subagent_type: general-purpose`, each prompt starting with the persona's voice and
lens, then "Read only. Change nothing and start no agents or reviews.", then the shared brief. They run in the background; never read their output files.

## 4. Relay as they land

When each returns, tell the user its gist in 2-4 bullets, and say how many are still running. Nothing more.

## 5. Synthesize when all are in

- **Verify before adopting.** Check any claim about the code (a cycle, an existing name, "this already means X")
  against the repo before you repeat it as true.
- **Where they agree** → adopt it.
- **Where they conflict** → pick one and give the reason in one line (e.g. "keep the module, with SpaceX's
  inverted arrow, which also fixes the loop Linus caught").
- **Output:** one table of what you'd adopt (names, shape, copy), then only the calls that are the user's (a
  reversal of something they decided, or added scope), each with options and your recommendation. Keep it
  short; the user reads the conclusion, not four transcripts.

When another skill called you, hand it this output with each seat's report or the reason it is missing, and return to
its next step.

Taste calls (names, copy, layout) are yours to make from the council's input. Don't hand them back as questions.
