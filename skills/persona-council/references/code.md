# Mode: code

Five engineers judge an implementation plan before any code is written, each through one lens. `/spec execute` runs
it on every code chunk right after preflight (`../../spec/execute.md` → *Then the persona council*); anyone can run it
on a plan in conversation.

Preflight walks the canon one rule at a time. The council asks the questions a rule table misses: will this still be
easy to change in two years, does each rule live where it belongs, what would a refactoring expert flag on sight.

## 1. The council

One lens each:

| Lens | Persona | Looks for |
|---|---|---|
| Long-term maintainability | A principal engineer who will own this code for five years | What the next engineer or agent gets wrong; one home for each fact and rule; what bites in year two |
| Proper layers | Vaughn Vernon | Each rule in the module and layer that owns it; dependency direction; one layer's words leaking into another's types |
| Code smells | Martin Fowler, with his *Refactoring* catalogue | Flag arguments, shotgun surgery, feature envy, primitive obsession, one rule written several ways; names each smell from the catalogue |
| Clean architecture | Robert C. Martin | The dependency rule; policy vs detail; use cases, not controllers, doing the orchestration; one reason to change, judged by who asks for the change |
| Clean code | Linus Torvalds | Names that say what the code does; data structures first; special cases removed; needless abstraction |

**Scale it.** For a small chunk (one or two files, no new type, module or boundary), run three: the principal
engineer, Fowler and Linus, and give Vernon's and Martin's questions to the principal engineer. When the project's
persona library has engineering reviewers, use those for the same lenses.

## 2. The brief

Write one brief that all five share, 300 words at most:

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

Council: <personas>. Inputs: the recon and preflight notes beside this file, <other files>. Opinions only.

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
