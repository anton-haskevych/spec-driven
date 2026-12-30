# Mode: code

3-5 experts judge an implementation plan before any code is written. `/spec execute` runs it on every code chunk
right after preflight (`../../spec/execute.md` → *Then the persona council*). Anyone can run it on a plan in
conversation.

Each reviewer first decides what they would build from the goal and the code, then challenges the plan through
their specialty. The implementer owns the resulting design.

## 1. Pick the council from the chunk's scope

There is no fixed roster. A council chosen for the work beats a standing one.

1. **Name the scope** in one line from the plan and the recon seam: what kind of work this is and where the risk
   sits. Usually it's a mix, such as "a new domain rule plus its persistence and tests".
2. **Pick 3-5 personas who'd each catch something different in that scope.** Use real, well-known practitioners or
   sharply drawn roles, one distinct lens each. Choose for the risk, not for fame, and never two with the same lens.
   A few starting points (illustrations, not a menu):

   | Scope | Lenses that tend to matter |
   |---|---|
   | Tests, fixtures, a test harness | Tests that pin the contract and not the implementation; speed and flakiness; fixtures and factories; what the suite fails to catch |
   | Domain and business logic | Aggregate and module boundaries; where each rule lives; one home for each fact; the domain expert's own words |
   | Architecture, a new module or boundary | Dependency direction; policy vs detail; the failure mode to design first; whether the boundary is needed at all |
   | Data, migrations, backfills | Safety of the change against real data; reversibility; one source of truth after the move |
   | API, wire format, integration | Contract stability; versioning; what callers get wrong |
   | UI | The real user's words and flow; state and the component split; accessibility |
   | CI, infra, tooling | Failure modes and recovery; cost; what the next agent or engineer has to know |

3. **Use the project's persona library first** when it has one (`SKILL.md` → *All modes*).
4. **Size it to the chunk.** Three for one or two files with no new type, module or boundary. Up to five when the
   chunk adds a boundary or spans several scopes.

**Every reviewer challenges the whole design.** Choose one of these reviewers for their ability to trace the
complete use case across components. Give them explicit responsibility for architectural coherence. Distribute
the standing questions across the same seats: long-term maintainability, proper layers, code smells, clean
architecture and clean code. A specialty adds a perspective without limiting what the reviewer can challenge.

Write down the scope line and one line per persona saying why they're on this council. The note opens with both.

## 2. The brief

Send the same brief to every seat (300 words at most). Give the outcome in the user's terms, binding decisions,
changed constraints, project rules and source entry points. Keep proposed mechanisms, preferred answers and
other reviewers' opinions out of the brief. Supply paths to the phase, recon and preflight for the second read.
Ensure the notes capture any amendments still only in conversation before launch.

Ask each reviewer to work in this order in one read-only assignment:

1. **Read the source first.** Trace one caller to the result. Follow the imports and branches in the component
   the plan will change. Which decisions change for different reasons? If a previous requirement disappeared,
   what would you have to edit in the remaining path? Sketch the simplest design you would maintain before
   opening the proposal.
2. **Now read the phase, recon and preflight.** Compare the amended plan with your design. What should change
   or stay and why? Challenge names, boundaries and complexity, then apply your specialty. What failure could
   survive the proposed first test? Give the smallest useful correction or explain why existing coverage suffices.

Return at most 400 words. First give a whole-design verdict. Compare the main component’s callers. What can
each select, and what else changes with that selection? Show the branch or dependency, who should own each
decision, and what stays or moves. Then give specialist findings. Check names against all callers. Anchor
each recommendation to file:line or plan item. If the design fits, say why.

## 3. Launch and relay

Launch together as in `SKILL.md` §3–§4, each with its lens and the shared brief. Use fresh context for each
reviewer (Codex `fork_turns="none"`, same model and permissions). Include the checkout path and relevant
instructions explicitly. If a standalone conversational proposal has no file, send it to the same reviewers
after their initial design replies. Relay each reviewer's gist as it lands.

## 4. Synthesize

Compare the raw replies with the proposed decisions before summarizing. Account for every recommendation
that could change the design, behavior, scope or verification, including minority findings inside an approval.
Merge duplicates only when the same change resolves them. A test for a failure and a proposal to move the
responsibility that causes it are separate decisions. Resolve disagreements on evidence, regardless of votes.

Decide the underlying concern separately from the suggested fix. When keeping inherited behavior, identify
the current user, contract or failure it serves. An internal reference alone cannot establish current demand.
Preserve compatibility when unsure. Where the change would couple independent policies, keep each with its
owner. If you choose a different fix, put that change under *Adopted* and only the declined remedy under
*Not adopted*. The implementer must be able to follow *Adopted* without rereading the objections.
For disputed ownership, name both the code that will take responsibility and the import, option or branch
that will leave the old owner. If nothing moves, justify keeping the current coupling.

- **Verify against the code before adopting.** A reviewer's claim about behaviour ("this row can arrive null") is
  checked against the code or a test. If it's wrong, it goes under *Not adopted* with the evidence. When
  evidence is missing, mark the claim unverified there. Adopt the check that will settle it before dependent
  work, leaving the choice open until then.
- **House rules win.** A point that contradicts `principles.md`, the project's `CLAUDE.md` or its rules loses unless
  it says why the rule is wrong here. Then it's a fork, not an adoption.
- **Keep scope tight.** Reassess existing choices the plan extends or relies on. Defer unrelated issues with
  the reason and where they belong. Never silently defer something required for the stated outcome.
- **A fork** is a decision needed to proceed that reverses the user's decision, adds scope or falls under *Ask* in
  `../../spec/SKILL.md` → *Say if wrong*. A declined
  suggestion alone needs no escalation. Names, where a rule lives, and the shape of a type are yours to decide.

## 5. Output

When the work belongs to a spec, write the note to
`docs/specs/<name>/research/phase-<N>/YYYY-MM-DD-<chunk>-council-plan.md`, next to the preflight note. Otherwise
show it in the conversation.

```
# Phase <N>: persona council on the plan (YYYY-MM-DD)

Scope: <one line>. Council: <persona> (<why, one line>), … Standing questions: <which persona owned each>.
Inputs: the recon and preflight notes beside this file, <other files>. Opinions only.

## Verdicts
| Question | <persona> | <persona> | … |

## Adopted
| What changes in the plan and where | Why (reviewer and evidence) |

## Not adopted, and why
- **<point>** (<reviewer>) — rejected with evidence, or deferred with reason and destination.

## Forks for you
- <question> · options · recommend <answer>     (omit the section when there are none)
```

Check the note against each reply for omissions. Hand back *Adopted* (the amendments to apply) and
*Forks for you*. Keep decisions in this one note. Execute goes on with its *Forks* step (`../../spec/execute.md` §3).
