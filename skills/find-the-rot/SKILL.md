---
name: find-the-rot
description: "Find the design problem under a symptom, before anyone fixes it. Lists all symptoms, traces one real case from entry to exit with a measurement per layer, names the layer that is sick and the rule that is missing, and explains what made it possible to build it that way. Ends in a diagnosis and a verdict on size: a local fix, a wider scope for the current spec, or a spec of its own. Use when the user zooms out: \"what is the whole picture\", \"where does the rot (or the smell) come from\", \"which layer is responsible\", \"why was this possible in the first place\", \"is this a cover-up for bad design\", \"why does this take so long or so much\", or when the same kind of bug keeps coming back. It reads and measures only. For how many places share a known cause, and for cutting a plan down, use widen-then-cut. For one bug whose design is fine, use the debugger agent."
argument-hint: "<the symptom, system or spec that feels wrong>"
---

# Find the rot — from the symptom down to the design

Bad breath sends a careless doctor to the stomach. A good one asks for the other symptoms first, checks what is healthy,
and finds the tooth. This skill is that doctor. **It ends in a diagnosis. It builds nothing and plans nothing.**

`widen-then-cut` looks sideways: where else does this happen, and what is the smallest plan? This one looks down:
which layer is sick, and why could it get sick? Run this first when the cause is unknown, then that one for the plan.

```
1 SYMPTOMS ─► 2 PURPOSE ─► 3 TRACE ─► 4 LAYER ─► 5 RULE ─► 6 HOW IT GOT IN ─► 7 BIG ANSWERS ─► 8 VERDICT │ stop
```

## Constants

- **Put down every solution first, also your own.** List the fixes already on the table, yours, the user's and the spec's, for
  yourself, and treat each as a guess until step 7. An agent that already proposed a fix defends it without noticing.
- **Measured or read, never assumed.** Every number has a command behind it, every claim about code a `file:line`. The rest is
  marked "not checked". Measure the whole thing once before any part: a part that was easy to measure is rarely the cause.
- **Healthy is a possible answer.** "The design is fine, this is one mistake in one place" is a full result. The user's word "rot" and the
  name of this skill are no evidence. Don't invent any.
- **No blame.** Each step made sense to whoever took it. The question is what let it through.
- **Look, don't touch.** Read-only commands, probes in the scratchpad. Ask before a probe that could slow down or change anything real.
- **Size the work to the question.** Do it yourself. Use [explore-waves](../explore-waves/SKILL.md) only when the trace
  crosses parts you can't read in a few steps.

## 1. Symptoms
List everything that is off, not only what was reported: what the user sees, what logs and numbers show, which earlier fixes
touched the same spot, which retries, caches, locks and timeouts sit around it. Then list what is **healthy**. It rules out layers
faster than anything else.
*Done when* you have at least one symptom nobody mentioned, or looked for one and say where.

## 2. Purpose
Forget the code for a moment. One sentence: what is this part of the system for, in the user's words? Then the least it could
cost: how much data is there, how often does it change, how few steps would do it with nothing but paper?
The distance between that and today is the size of the problem. No distance, no rot.
*Done when* the least is a number or a short list of steps, not an adjective.

## 3. Trace
Follow **one real case** from where it enters to where somebody sees the result. One row per layer:

| Layer | What it does here | Today | The least | Healthy? |
|---|---|---|---|---|

What "today" holds depends on the symptom:

- **Slow or heavy:** time, count and size. Count how often a step runs, not only how long one takes.
- **Wrong or surprising:** what the layer knows, what it decides, and where it got that.
- **Keeps coming back, or out of date:** who else decides or copies the same thing, and whether they agree.

*Done when* the rows add up to the symptom. If they explain 2 of 10 seconds, or one of three wrong cases, keep tracing. An incident
that is over can't be measured again: replay one case, do the arithmetic for the rest and name the gap.

**Short way out.** One place is wrong, the rest is healthy and nothing like it came up in step 1? Look up how it got in (step 6), then
give the diagnosis, the evidence and the verdict *Local* in a few lines. Leave out the other parts.

## 4. Layer
Name the first layer where today leaves the least behind. Then test it both ways:
- Make only this layer perfect in your head. Is the symptom gone?
- Make every other layer perfect and leave this one. Is the symptom still there?

Two yeses, or it is not the layer. When two
layers multiply each other, such as how often it starts and how long it takes, name both. Faults that don't touch each other get a
diagnosis each. Don't stretch one rule over them. What is loud is often downstream: the place that burns is where the waste ends up.

## 5. Rule
Say what is missing as a rule the system could keep, in one sentence: "**Every <thing> has <one owner, one time, one place>.**" It has
to explain all symptoms from step 1, and one case nobody has mentioned yet. Go and check that case.

Patterns worth trying on. Several fit at once most of the time, so keep going after the first. None of them is an answer by itself:

| Pattern | How it shows |
|---|---|
| A conclusion nobody owns | Facts are stored, what follows from them is worked out again by every reader |
| Work follows the clock or the size | It runs when nothing changed, and grows with everything there is |
| A tool used for another job | A carrier used as a database, a log used as state |
| One rule in several places | The copies drift, and fixes land in one of them |
| Two sources of truth | Something has to reconcile them, and that something is the slow or wrong part |
| A bad state can be written down | Every reader checks for it, and one forgets |
| A cover-up | A retry, cache, lock, timeout or null check that hides why it is needed. Ask what breaks without it |

A comparison helps the user ("like rendering the whole page again for one letter"). Say where it stops being true.

## 6. How it got in
Why was it possible to build it like this? Look it up: `git log -S`, `git blame`, the spec or PR that added it, the decisions
in ledgers.
- What was true when it was built and isn't any more? Ten times the data, more users, a second caller.
- Which reasonable steps led here, one after the other?
- What would have caught it? A test that counts, a type, a boundary, a question in review. Why wasn't it there?

*Done when* you can name one guard that would stop the next case of the same kind, not only this one.

## 7. Big answers
Take the ideas somebody really put on the table, big (another architecture, a rewrite, a server) and small (your list from the
beginning). Invent none to reject them. For each: does it put the rule from step 5 in place, or move the problem? What is there already? One line each.

## 8. Verdict — stop for the user
Pick one, and say what would change your mind:

| Verdict | When | What follows |
|---|---|---|
| **Local** | The design holds, one place broke it | Fix it there. No spec |
| **Wider** | The current spec or task treats the symptom, and the rule fits inside it | Say which line of its scope changes |
| **Its own spec** | The rule reaches beyond the current work | The fix at hand may go on as relief, named as such, with what it doesn't cover. Say what the new spec is about in one sentence |

Never let relief pass for the cure. If a patch already went in, say what it stopped and what is still sick. If
the cure already went in, say so and name only what is left.

## What the user gets
Short, simple words, most important first:
1. **The diagnosis** in one or two sentences. Lead with the correction if it contradicts something said earlier.
2. **The trace table**, healthy layers included.
3. **The missing rule**, and how the sick path would run with it.
4. **How it got in**, and the guard that was missing.
5. **The big answers**, one line each.
6. **The verdict**, and the one decision that is the user's.

In a spec, offer to save it under the spec's `research/`, as its rules for snapshots say. Otherwise it lives in the reply. Then stop. Name
what could come next, `widen-then-cut` for the plan or `/spec prep` for a new spec, and leave the start to the user.

## Worked example: a Mac at load 187 (2026-12-31)

| Step | What happened |
|---|---|
| Symptoms | 30 copies of one background job. The first answer was a lock and a cache, the second a queue. Both came before the trace |
| Purpose | Keep this computer and the teammate's up to date. 8.5 MB of data, 415 changes a day, about 75 ms to work out everything |
| Trace | One thing from the local database 0.008 ms, all states 41 ms, one Git start 13 ms, one job with nothing to do 2,280 ms with 141 Git starts. The part measured first had shown only 20 of them |
| Layer | Not Git, not the network, not the job. The store: it kept facts and no conclusions |
| Rule | Every conclusion has one owner who works it out when a fact changes, and everybody else reads it |
| Big answers | A server moves the problem. A hexagonal architecture was partly there, and clean layers can still work everything out again |
| Verdict | Its own spec. The lock stays as relief: it stopped the pile-up, and each job still cost the same |
