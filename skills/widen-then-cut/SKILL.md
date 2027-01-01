---
name: widen-then-cut
description: "Before proposing a fix for an issue, a design for a new feature, or a change to an existing system: get wider with evidence, then cut back to the smallest thing that does the job. Quick pass (no agents, under a minute): ground it in what is really there, name the real change in one sentence, check how far it reaches, and say so instead of answering only the narrow ask. Full loop, only on the user's word (\"widen-then-cut full\", \"think wider\", \"there are hundreds of these\", \"is this the only one\", \"think about the whole thing\", \"once and for all\", \"too much, what do we really need\"): find what the decision turns on, test the easy answers by experiment, widen the options with a council, cut the plan back, and stop for the user. When the cause is unknown or the design itself is in doubt, find-the-rot comes first. Never start it by yourself inside a running /spec mode or on a phase with an agreed plan."
argument-hint: "<the issue, feature ask or system to improve> [full] [resume <step>]"
---

# Widen, then cut — get wider with evidence, then cut back

A way of working for three starting points: **a family of issues, a new feature, an existing system to
improve.** It builds nothing: it ends in a verdict (quick pass) or a cut-down plan (full loop).

Inside a running `/spec` mode the plan is that mode's business. Use this there only when the user asks for it.

The failure it prevents has two halves. First the agent answers only the narrow ask: it patches the one
spot, builds the feature exactly as worded, or tweaks the system where it was pointed, until the user says
"think wider". Then, once it has gone wide, nobody cuts the plan back, until the user says "too much".

```
QUICK PASS (always)           FULL LOOP (on the user's word)
1 GROUND ─► 2 NAME ─► 3 REACH ─► 4 TURNS ON ─► 5 TEST ─► 6 WIDEN ─► 7 CUT ─► 8 AGENT-READY ─► 9 FREEZE
                        │ stop: say what you found                    │ stop                │ stop
```

## The same steps for three starting points

| Step | A family of issues | A new feature | Improving an existing system |
|---|---|---|---|
| 1 Ground | The exact cause, shown | What exists today, and what is really being asked | How it works now, and where it hurts |
| 2 Name | The mechanism | The real change | The real limit |
| 3 Reach | Other places with the same mechanism | Other screens and flows it touches | Everything that depends on it |

Steps 4 to 9 are the same for all three.

## Constants

- **The reader of everything built in a codebase is an agent.** Never ask who the reader is.
- **Start nothing nobody asked for.** Unless the request was to make the change: no fix, no branch, no
  session. No agents in the quick pass. When something becomes startable, say so in one line, once. The user says when.
- **Evidence before claims.** Show the snippet, the screen, or the number with the command behind it.
  What you could not check is "unverified". A count you copied from someone else is labelled as theirs.
- **A surprised user is a finding.** Check what they did and saw before explaining anything.
- **Correct yourself out loud.** If a later step contradicts what you said, lead with the correction.
- **Read today's code.** If the checkout is behind or dirty, read `origin/<default>` from a plain
  `git archive` copy in the scratchpad.

## Quick pass

### 1. Ground
Look at the real thing before saying anything about it: the line and its history (`git blame`,
`git log -S`), the running screen, the logs of what the user did, the code that already does something
close to the ask.
*Done when* what you say is shown, not asserted.

### 2. Name
One sentence, not the surface ask:
- an issue: "**<something> is assumed at <a place>, and nothing compares it with <the real thing>.**"
- a feature: "**The real change is <what must become true>, not <what was literally asked>.**"
- a system: "**It is limited by <the one thing>, and <the ask> is one symptom of that.**"

*Done when* the sentence would also explain a case nobody has mentioned yet.

### 3. Reach
One search: where else does this sentence apply? Only the order of magnitude matters: one place, a few,
or many. Do not break it down.

**Then stop and say it:**
- narrow → "This is one place. Here is the change: …"
- wide → "This reaches about N places. The narrow answer covers k of them. The sentence: <step 2>.
  Say `full` and I run the whole loop."

**If the request was to make the change, go on and make it** after saying this, as asked and no wider. The stop is for
an open question, not for a fix the user already ordered. When it is wide, report the rest of the reach with the result.

Never present the narrow answer as the answer when the reach is wide, and never end on "want me to add
that?".

## Full loop

### 4. What the decision turns on
Before measuring anything, ask: **would any value of this number change what we do?** If not, do not
gather it. The decision usually turns on one of three things:

| It turns on | Look for | Counts |
|---|---|---|
| **One place everything passes through** | That place, and what breaks if the change hooks there | Do not matter. "Many" is enough. |
| **No such place: the cases are scattered** | The full list: read-only explorer agents returning `site \| why it belongs \| live / latent / safe`, every file covered | The list is the work |
| **Several separate areas competing for attention** | Which matter: production (read-only, counts only) if shipped, real use if not | Rank and cut by them |

Look for the single place first. It is the cheapest answer and it makes the other two unnecessary.
*Done when* you can name what the decision turns on and show that one fact.

### 5. Test
List every claim the plan would rest on and every easy answer (an upgrade, a setting, a library feature,
a piece that already exists). Try each: compile it, query it, click it. Probes live in the scratchpad
with throwaway resources. Reading a library's code is not a test of what it does. Library facts come
with sources.
*Done when* each claim has saved output or is marked unverified.

### 6. Widen
Run `spec-driven:persona-council` in its default mode (in Codex, read the bundled
[Persona Council](../persona-council/SKILL.md)) with an ambitious brief. Brief it on the real scope from step 2, not on
the narrow ask. Give the facts from steps 1 to 5 and no proposal of yours, and ask every seat for its own options.
One table of options, including "do nothing" and the big moves, so they are ruled out on evidence.
**Every option says what it covers:** the original ask, each place from step 3, and when the user or the build would notice.

### 7. Cut — stop for the user
Every part of the candidate plan answers four questions:
1. **Source or symptom?** Does it act where the thing starts, or patch and watch downstream?
2. **By default?** Does the next new case get it automatically, or only if someone remembers?
3. **Which link can be deleted?** Write the chain of reasons that leads to this part and try removing one.
4. **Evidence it matters?** From step 4, real use, or the user's own words. None means a later card.

Default cuts: anything that only detects after the fact, heavy machinery per change, anything with no
evidence it matters. Prefer the plan that deletes a mechanism over the one that adds a second.
Show **kept, cut, held back**, each with its reason, and wait. This decision is the user's. When nobody is there to
answer, the reply holds the whole table and the work ends here.

### 8. Agent-ready
For everything the plan adds that an agent will meet: the message is the guidance (the fact with real
names, the one fix, what happens next, the non-fixes with a reason, under 8 lines); one paragraph in the
rule file that already loads there; the cheap wrong moves named and blocked where they get typed; an
agent test (seeded tasks, fresh agents, scored by script) as a deliverable.

### 9. Freeze — stop for the user
One page for the human in simple words (an Artifact, or the reply itself when you can't publish a page): what is there
today, what the decision turned on, the plan in phases, what covers what, what was cut and why, proven versus unverified. Then hand to the
project's planning flow (`/spec prep` where the project uses it). Nothing is built before the user's go.

## Two worked examples

| Step | An issue: a crash (2026-11-24) | A feature being built: app updates (2026-11-25) |
|---|---|---|
| Ask | "Fix this export crash." | "Why did the old popup come back after I changed pages?" |
| Ground | A label said "never empty"; a later cleanup trusted it and deleted the null check. | Header icons change pages in code; the update only listened for link clicks. The first answer was theory and missed this. |
| Name | "Can this be empty" is assumed in Java, and nothing compares it with the database. | The real change is "the app updates on any page change", not "on a link click". |
| Reach | Many. | Many; the narrow answer (four header icons) covered 4. |
| Turns on | Several separate areas with no single place: production evidence ranked them. | One place every page change already passes through (the router). The breakdown by kind never mattered. |
| Without the quick pass | The cause was stated twice before it was checked. | The agent offered to convert four icons; the user had to say "there are hundreds" and start the research by hand. |
| Cut | A runtime helper was deleted; a compile check stayed. | The link listener was deleted; one hook on every page change stayed. Real links became their own spec. |
