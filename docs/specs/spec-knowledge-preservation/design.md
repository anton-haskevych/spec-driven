# Can a new worker make the decision?

## Where the previous handoff failed

A team moved a service comparison earlier in its plan. The revision preserved the benchmark matrix, a scoped budget and the new order. The author had also learned why the team was considering a persistent service, what production incidents showed and what would justify carrying a new operating cost. The worker could run a technically sound benchmark without understanding which failure mattered to the people using the site. A follow-up question prompted a second edit to recover that information.

Two failures can happen independently. A requested comparison can be left out while the plan is written. A task called “compare the two approaches” can also survive while the reason for comparing them disappears. Both happen in the author's hands, so the author compares the plan with the conversation. The review looks at what is left.

The plugin already asks for this reflection at handoff. A planning conversation can end as soon as the author publishes, and a revision can send work immediately. Capture the knowledge while the author still has it.

## Normal experience

```text
User request and corrections    Evidence gathered in the project
               \                  /
                Author checks the intended results
                              |
            Current decision in the appropriate spec file
              + phase guidance and precise source links
                              |
       Existing independent panel checks every phase
                              |
       Direct execution, resume, local or remote worker
                              |
           Changed evidence or a new user decision
                              |
           Update affected guidance and durable history
```

**Planning.** Keep the short product brief readable. Carry technical requests that do not fit there into the existing spec guide, planning evidence and phase instructions. Compare the plan with the original request and subsequent corrections before showing phases, and again before saving. Fold any required mapping into the existing presentation. A comparison can legitimately end with “keep the current system.”

**Review.** A specialist reads what a new worker would have. A useful finding sounds like “The phase asks for the cheaper option, but the cited budget covers the cache only. A worker could reject the service on the wrong basis.” The lead verifies the source and corrects the plan within the approved scope. Unrecoverable evidence stays unknown. A genuine product choice follows the existing decision process.

**Work.** A new worker gets the decision, the reason it matters, the relevant evidence and where to check it. The worker can disagree with the original recommendation using better evidence. A working hypothesis cannot authorize a deployment, purchase or scope change.

**Revision.** Moving a comparison before consolidation changes the baseline. Move the rationale, remove the obsolete wait and explain how to model consolidation before the real change exists. A downstream worker must see what to reuse even if the comparison rejects the proposed service. History explains the old order without issuing outdated instructions.

## What earns space

Preserve a fact when omitting or misstating it could change the scope, design, evidence collected, cost assessment, safe action or conclusion. Ask what a competent worker could reasonably do differently without it.

| Question | What belongs in the spec when relevant |
|---|---|
| Who experiences the problem? | Affected people, observed impact and business goal |
| What led us here? | Measurements with units, time window, conditions, source and confidence |
| How might the solution work? | Proposed architecture, boundaries, reusable code and implementation constraints |
| What else did we consider? | Credible alternatives, reasons for rejecting or deferring them, and when to reconsider |
| What did the user decide? | Scope of each constraint, cost ceiling, preference or authorization, including later corrections |
| What is still open? | Uncertainty, decision criteria, reversal conditions and the next consumer of the result |

A small copy change may need one sentence. An architectural comparison may need a table and links to several sources. These questions guide judgment. Empty headings, transcript dumps and guessed motivations make the next worker's job harder.

## Decisions

| Decision | Why | Alternative considered |
|---|---|---|
| Authors reconcile the original ask while it is available | A reviewer can spot contradictions but cannot reconstruct a private fact missing from every source | Depend entirely on independent review |
| Keep the short brief and store technical detail alongside the decision it informs | Product intent survives and implementation evidence remains available | Expand every brief into a technical report |
| Compare the plan with the request while writing it | Both failures happened there. A tool can only check what the author already listed | Labels on tasks and a check that refuses edits, built in PR #215 and cut |
| Give the existing integration architect the worker perspective | This role already receives the live tasks and waits for every phase | Add a sixth specialist or a new approval |
| Summarize once and link the source | The phase must stand on its own for the decision. Detailed evidence can be checked when needed | Attach all research to every assignment |
| Revise current guidance and preserve dated history | Workers get the latest decision and can inspect its basis | Rewrite evidence or append conflicting instructions indefinitely |

## Left out

The guard on plan edits with its labels, version comparison during a review, label collisions between specs, extra notices to running workers, choosing research by importance, live agent runs on every path. Anton did not ask for them and agreed to cut them.

## Limits

No new user commands, recurring questionnaire, plan sign-off, compulsory file, additional reviewer or migration of unrelated specs. No automatic search of chat history. Use available and authorized evidence, and respect the visibility of the destination. Keep sensitive details and private transcripts out of public documents, fixtures and remote briefs. Avoid copying irrelevant personal information. If the evidence cannot be shared, give a safe summary and state the remaining limit.

[Workflow procedures](../workflow-procedures/design.md) owns how an agent performs a job. This spec owns the facts and decisions for the particular work. Both must reach the worker without weakening existing checks.
