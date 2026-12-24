# Goal Paths — Product Brief

## Who & what
Anton, and every agent working a spec in a big project (CRM: 445 specs), wants the agent to know how specs
fit together: which goal a spec serves, what stands between today and that goal, and what waits on what and why.

## Why
Specs relate, but no agent can reason over the relations. Two specs planned the same cleanup with different
answers; an umbrella spec restated its child's work and promised a start that was blocked; "how do we get to
clean data for Academy" took a session reading seven specs and drawing the chain by hand.

## What we'll build
- A goal: a named finish line (what "done" means, in plain statements) with the specs on its path, each in a
  role (built once for everyone / this customer's work / keeps it clean, not blocking), the reason for each
  wait, and what is off the path and why.
- Every spec an agent opens says: serves <goal> as <role>, what it unblocks, what it waits on and why, and
  the goal's longest pole. With that the agent ranks work by what the business needs, plans which phases come
  next, and answers "what's next and why" without re-reading other specs.
- The same picture as a page for Anton, like the hand-made chain page he liked.
- A warning when new work repeats work another open spec already plans for the same ask.
- Short guidance for agents: when new work is a new spec, a phase, a dependency or a replacement, and what an
  umbrella spec owns (strategy and order, never a copy of a child's work).

## The real change
A goal becomes something the tools know about, and the order between specs becomes a dependency with a
reason instead of a sentence of prose.

## Where it touches (product level)
- What an agent sees when it resumes, executes, reviews or creates a spec
- The board and the open-work list (ranking by the goal a spec serves)
- Prep, create and review (overlap warnings, how to link new work)

## Out of scope
- Specs nested inside specs (folders within folders)
- Backfilling CRM's existing specs; goals and reasons fill in as specs are touched
- Anything Anton types: it all fires inside the existing sub-commands
