# Mode: code

3-5 experts judge an implementation plan before any code is written. `/spec execute` runs it on every code chunk
right after preflight (`../../spec/execute.md` → *Then the persona council*). Anyone can run it on a plan in
conversation.

Preflight walks the canon one rule at a time. The council asks the questions a rule table misses, from the experts
this particular chunk needs.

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

**Always covered, whoever sits on the council.** These are the user's standing questions for any implementation:
long-term maintainability, proper layers, no code smells, clean architecture, clean code. Each must have an owner on
the council. Give one to a reviewer whose lens is close to it rather than adding a persona just to tick it.

Write down the scope line and one line per persona saying why they're on this council. The note opens with both.

## 2. The brief

Write one brief that the whole council shares, 300 words at most:

- **The chunk goal** in one sentence, and the plan *as preflight amended it*: files, new types and their names,
  where each rule lives, dependency direction, the nearest precedent (`file:line`).
- **What preflight already decided or rejected, and why**, so they push back on it instead of proposing it again.
- **Paths to read**: the recon note, the preflight note, the files at the seam. They edit nothing.
- **The same three questions for everyone:**
  1. Through your lens, what in this plan will hurt us? Cite `file:line` or the plan item.
  2. What would you change in the plan? Be concrete: the name, the file, the layer.
  3. What is the one thing that will bite us?
- **Their answer:** 400 words at most, every point anchored to code or to a plan item.

Don't present the plan as settled, and don't hint at the answer you want.

## 3. Launch and relay

As in `SKILL.md` §3–§4: all in one message, `subagent_type: general-purpose`, `run_in_background: true`, each prompt
opening with the persona's voice and lens, then the brief. Relay each one's gist as it lands.

## 4. Synthesize

`SKILL.md` §5 applies, plus:

- **Verify against the code before adopting.** A reviewer's claim about behaviour ("this row can arrive null") is
  checked against the code or a test. If it's wrong, it goes under *Not adopted* with the evidence.
- **House rules win.** A point that contradicts `principles.md`, the project's `CLAUDE.md` or its rules loses unless
  it says why the rule is wrong here. Then it's a fork, not an adoption.
- **Don't widen the chunk.** A smell that exists already and that the plan doesn't make worse goes under
  *Not adopted* as a backlog candidate.
- **A fork** is only a call that reverses the user's decision or adds scope. Names, where a rule lives, and the shape
  of a type are yours to decide.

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
| What changes in the plan | Why (lens or persona) |

## Not adopted, and why
- **<point>** (<persona>): <reason or evidence>.

## Forks for you
- <question> · options · recommend <answer>     (omit the section when there are none)
```

Hand back to the caller: *Adopted* (the amendments it must apply to the plan) and *Forks for you*.
