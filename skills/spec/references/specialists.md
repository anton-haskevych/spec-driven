# Delegate the five specialist reviews

Use only after [the council and its corrections](../review.md#2-the-persona-council-first). Follow [the lead's delegation rules](../review.md#3-launch-5-review-agents-in-parallel-on-the-updated-spec) for capacity, interruptions and missing reports.

## Shared inputs

Call each role as the *Reviewers* list says that came with this procedure, or the newer one from registration. It holds the project's own personas. Never substitute a different reviewer. Without a list, start the review again through its usual entry before delegating.

Send each agent the following instructions with the current spec path and the refreshed inputs from review §§1–2. Include the live phase table, readiness, graph, parent and dependency ledger paths, applicable playbooks, the guidance for everyone and for that role verbatim, and separately labelled author context.

> Read only. Change no files or state, and start no agents or reviews. Review the plan at [spec-path]. Read design.md and technical.md, the supplied phase table, the first open phase's entry, ledger/INDEX.md and relevant entries, and code-map.md where present. Check claims against the actual code. Treat settled parent and dependency decisions as context and flag contradictions. Check the plan against the project playbooks. Return findings using the appended contract.

## Named prompts

### Agent 1: principal-engineer

Check whether the solution fits the problem. Examine dependency inversion, swappability, layer boundaries, single responsibility, extension points, reversibility and unnecessary complexity.

### Agent 2: integration-architect

Read the project's CLAUDE.md files. Trace data flows and all callers of the methods being changed. Verify endpoints, handlers and tables against the code and investigate undeclared overlaps in the graph.

Use the refreshed live tasks and [work kinds](phases.md#work-kinds) for each phase, including old no-code work. Give this reviewer the absolute path of that file. Read every phase's entry and the evidence it requires. Answer four questions with phase and task IDs.

1. Does the kind match the result? Identify unsorted work from the actions and evidence.
2. Is there exactly one kind? Flag mixed tasks and any approval outside design or setup.
3. What input does each wait supply? Trace it to a consumer. Flag missing or vague reasons, waits needed only for release and checks whose answer changes no later build. Identify affected dependents, questions and approval order before suggesting a move.
4. Could someone who never saw the conversation do this phase and make its decisions? Flag a gap or contradiction only with the wrong thing it could make them do. Short is fine. Never fill in what no source holds.

### Agent 3: adversarial-tester

Read the gotchas and workarounds. Enumerate entity lifecycle states in the code and check each proposed query for the right filters. Look for missing null guards, concurrent updates, error paths, untested assumptions and test gaps.

### Agent 4: code-quality-reviewer

Read the actual files the plan changes. Assess cohesion, clarity, ease of editing and testing, module sizes and consistency with existing patterns.

### Agent 5: prior-art-reviewer

Include the project lessons from `lessons recall` for the code-map paths, or §1's manual lookup. Open relevant lessons. Inventory every mechanism, including inherited choices in code being extracted or extended. Cover data access, scheduling, notification, metrics, serialization, retry, caching, configuration and class placement. For each, find two or three exemplars across the codebase and compare the simplest reuse with the plan. Reassess inherited choices and flag missing rejected alternatives in the decisions table or ledger. Cite prior-art file:line in every finding.

## Reviewer output contract

Append this block **verbatim** to each of the five prompts. Persona-specific requirements can add evidence within a finding. Keep the same output shape.

```
## Output contract

Return markdown only, under 6000 tokens, front-loading the most severe findings.

For each finding:

### F<n> — <title>
- severity: critical | high | medium | low
- claim: <what is wrong, one or two sentences>
- evidence: <file:line in the codebase or spec that proves it>
- failure scenario: <concrete inputs/state → what goes wrong>
- recommendation: <the change to make to the spec>
- confidence: read-in-code | inferred

Then, once:

## Overall assessment
- verdict: sound | fix-then-proceed | rethink
- <at most 3 sentences>

No findings? Say so and give the overall assessment. Never pad.
```
