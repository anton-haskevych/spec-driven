---
name: phase-preflight
description: Pre-implementation review of a planned unit of work against named engineering canon (Clean Code, Clean Architecture, SOLID, DDD) plus the project's own rules, grounded in the real code it will touch. Use before writing any code for a spec phase, a planned chunk, or a feature plan; when the user asks to sanity-check a plan, review a phase before building, or check a design against principles; and as the gate between spec-driven Stage B context load and decomposition. Produces findings that change the plan, not a grade.
argument-hint: <spec name + phase id, a plan description, or "current phase">
allowed-tools: Read, Glob, Grep, Bash, Write, Edit
---

# /phase-preflight

Review a unit of work **before** it is built, against named canon and the house rules, grounded in the code it will actually touch. Show why the design fits the goal and what needs to change. A sound plan can stand unchanged.

## The one rule

**No finding without a `file:line`.** A principle stated against a plan's prose is a lecture. A principle stated against `CommunicationMessage.java:196-203` is a finding. If you cannot anchor it, you have not read enough code yet. Go read more.

Corollary: do not review from the phase file alone. The phase file is a claim about the code. Half the value of this skill is discovering where that claim is already wrong.

## Scope

Review the planned change, including existing decisions it relies on, extends or makes permanent. Leave unrelated code and the rest of the spec alone.

If there is no plan in scope, ask what is about to be built. One question, then proceed.

---

## When invoked from `/spec execute`

Execute mode (`execute.md` → *Preflight the plan — the gate before decomposition*) calls this after phase-seam recon and before decomposition, and hands you three inputs: the phase entry, the recon note under `docs/specs/<name>/research/phase-<N>/`, and `principles.md`. Use them; do not rediscover them.

- **Stage 0, item 2** reads the files the *recon seam* names, not only the ones the phase file names. Where the two disagree, that disagreement is your first finding.
- **Stage 0, item 3** skips directories the recon already outlined — read its note instead of re-running `ast-grep outline`.
- **Stage 1** treats `principles.md` as the house rules, ranked above the canon.
- **Stage 4** starts from the recon's testing-issue estimate and reports only deltas: obstacles recon missed, or estimates it got wrong. Do not restate its list.
- **Stage 5** output goes back to execute mode, which applies all amendments and defaults, convenes the persona council on the amended plan next, and asks your forks together with the council's. Put the amended plan into your note, because the council reads that. Persist the note and ledger entries yourself as usual.

Scale the explanation to the decision. A local change that follows a proven path may need just one sentence.

## Stage 0 — Ground

Read, in this order. Do not skip to the canon.

1. **The goal.** From the phase or conversation, separate the required outcome, explicit decisions and compatibility constraints from proposed mechanisms. When direction changed, identify what the new decision supersedes.
2. **Every file the current change relies on.** Check the plan's `file:line` references against the source. Leave future work inventories alone unless they constrain this change. If evidence is missing, identify what must be verified before relying on it.
3. **The surrounding package,** structurally. Use `ast-grep outline <dir> --items exports --view digest` before reading any full file. That is what surfaces sibling patterns cheaply.
4. **The tests that guard the code in scope.** Specifically the architecture or lint rules the plan claims it will satisfy. See Stage 4.

Record anything the plan asserts that turned out to be false. Those are findings before you have opened a single principle.

Trace a real caller to the observable result. Follow another path when a required outcome crosses a different boundary. Inspect the imports and branches. Which decisions change for different reasons? Who should own them? Do the names still fit? Sketch the simplest design that meets today's constraints and compare it with the plan.

Ask what would disappear if a temporary assumption went away. Preserve work and required behavior while reconsidering how they are implemented. A test or migration path that dictates normal behavior needs a concrete reason.

## Stage 1 — House idioms outrank the canon

Before any named principle, answer: **how does this codebase already solve the concerns in scope?**

Look for the dominant pattern among siblings. If six classes in the package are named `*Policy` and hold static pure methods, that is the idiom, and a plan that introduces a `@Service` for the same job is wrong even though no canon rule forbids it.

Then read the project's own rules, nearest first:

1. The closest `CLAUDE.md`, then parent ones
2. `.claude/rules/*` (or the project's equivalent)
3. Any principles file the workflow loads (for spec-driven work, `principles.md`)

**Where the canon and a house rule conflict, the house rule wins, and you state the conflict explicitly.** Do not silently apply the canon over a documented local decision. Do not silently apply a local decision you think is wrong without naming why.

## Stage 2 — The canon passes

Check every applicable rule in the four passes against the trace. Report the rules that affect a decision, grouping those with the same consequence. When crossing a boundary, explain who owns the policy and which way the dependency points, even if unchanged.

**Verdicts:**

| Verdict | Meaning |
|---|---|
| **Violated, fix here** | The plan breaks it, and fixing it is inside this unit's blast radius |
| **Violated, out of scope** | Unrelated to the change. Record as a ledger or backlog candidate, do not expand scope |
| **Bites** | Not violated, but it constrains *how* this must be built. The most useful verdict; most rows land here |
| **Inert** | Genuinely does not apply. Omit it |

Every non-inert row names a file, function, or type in its consequence. "Consider separation of concerns" is not a consequence. "`validate()` at `:196-203` answers to two actors; extract `MessageSenderPolicy` beside the existing `MessageStatusTransitionPolicy`" is.

### Pass A — Clean Code

Names (intention-revealing, meaningful distinctions, one word per concept, solution-then-problem-domain). Functions (small, one thing, one level of abstraction, few arguments, no flag arguments, no side effects, command/query separation). Comments (none by default; WHY only). Objects vs data structures (hide structure, Law of Demeter, object/data anti-symmetry). Errors (exceptions over codes, never return or pass null, Special Case pattern). Boundaries (wrap third-party, learning tests). Tests (TDD three laws, one concept per test, F.I.R.S.T). Classes (small, SRP, cohesion). Beck's four rules of simple design.

### Pass B — Clean Architecture

The Dependency Rule (source dependencies point inward only). The four circles and which one each planned artifact lands in. Crossing boundaries with plain data, never entities or ORM rows. Humble Object at untestable edges. Policy versus detail (the DB is a detail, the web is a detail, frameworks are details). Component cohesion (REP, CCP, CRP) and coupling (ADP no cycles, SDP, SAP). Screaming architecture. Tests as the outermost circle.

### Pass C — SOLID

- **SRP** by *actor*, not by "does one thing". Name the actors.
- **OCP**: can a new variant arrive without editing working code? Name the variant that will arrive next.
- **LSP**: would any caller need a type test for correctness?
- **ISP**: does any consumer depend on fields or methods it does not use?
- **DIP**: does high-level policy name a volatile concrete class? This is the row that most often turns up a real defect. Check whether the port the plan needs already exists.

### Pass D — DDD

Ubiquitous language (and the separation between the domain word and the customer-facing word). Entity versus value object. **Which layer owns each invariant**: a value object enforces its own in its constructor; the entity enforces only what is genuinely entity-scoped. Aggregate root and boundary. Cross-aggregate invariants must be eventually consistent, never enforced inline. One repository per aggregate root. Factories. Domain services versus policies (follow the local idiom). Domain events. Bounded context and shared kernel. Anti-corruption layer. Published language at the wire. Specification. Side-effect-free functions and assertions.

Skip a whole pass only when the work is genuinely outside it (Pass D on a CSS change), and say that you skipped it.

## Stage 3 — Guard blindness

For every rule the plan claims a test, linter, or ArchUnit check will enforce: **verify that guard can actually observe the violation.**

Read the guard. Check its predicate, its allowlist, and its exclusions. A guard that structurally cannot fail is worse than no guard, because the plan will cite it as evidence.

Typical blindness: the predicate excludes the exact shape in scope; the class is already allowlisted; the rule inspects a package the new code will not live in; the assertion runs against a parent that does not descend into the thing being asserted.

When a guard is blind, that is a finding, and the fix is its **own** change, separate from the feature. Tightening enforcement belongs in a dedicated commit or PR with an allowlist migration for grandfathered violations, never bundled into feature work.

## Stage 4 — Seam and testability

- **Size caps.** Which files does this push over the project's limit? Name them with current line counts. A file already at the cap needs its split committed *before* the new logic, as its own green commit.
- **Test value.** Which regression would each proposed test catch that existing coverage misses? Reuse an existing test where possible. Reserve expensive setup for failures that depend on the real boundary.
- **Missing fixtures.** What test data or harness does not exist yet?

## Stage 5 — Output

In this order. Findings first, always.

```
## Findings that change the plan

Lead with false assumptions. Give each finding a file:line and consequence.
If none, say why the plan holds.

## <Canon> against <unit>

Show the caller, owners and dependencies, then the decisions the passes informed.
Explain any inherited choice the new goal puts in doubt and what to keep, change or retire.

## Amendments

Numbered, concrete edits to the plan, including changes of ownership identified above. "Staff(null) throws from Staff's own
compact constructor, not from validate()." Not "consider stronger validation."

## Defaults applied

Each as the choice made, in one line. Execute applies them and lists them
under `Say if wrong:`.

## Forks for you

Each with a recommendation. Execute asks them after the council. If there are none, say so.
```

Which decision goes where is one rule for the whole plugin, `../spec/SKILL.md` → *Say if wrong*. Read that section when this skill runs outside `/spec`.

Then, when the work belongs to a spec, persist the review as an immutable dated note at `docs/specs/<name>/research/phase-<N>/YYYY-MM-DD-<chunk>-preflight.md` (next to the chunk's recon note; no chunk → use a short slug for the plan), and write any durable learning (a guard blindness, a house idiom, an aggregate ambiguity) as a ledger entry with the narrowest correct scope. Do not batch the ledger writes for later.

## What not to do

- **No ungrounded findings.** Repeated because it is the failure mode. Read the code.
- **Do not pad.** Inert is a legitimate verdict and using it honestly is what makes the review trustworthy.
- **Do not expand scope.** A real violation outside the blast radius is a ledger or backlog candidate, not a task for this unit. Say which.
- **Do not rewrite the plan.** Propose numbered amendments the human can accept or reject one at a time.
- **Do not grade.** "14 PASS / 3 WARN" tells nobody what to do next. The amendments are the deliverable.
- **Do not ask taste questions.** Naming, layout, and formatting are yours to decide. Escalate only forks where the answer changes the work.
- **Keep the review focused.** Existing code is in scope where the plan depends on it. A general audit belongs in `/code-review`.
- **Do not treat anything as throwaway** unless the user says it is.
- **Do not skip Stage 1.** A canon-correct design that ignores the local idiom is still wrong, and it is the most common way this review fails.
