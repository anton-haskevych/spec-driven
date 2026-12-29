# One procedure for the same responsibility

## The problem

A plan author chose review. The new session read as far as the council heading, interpreted the launch wording as a solo assignment and returned four findings without convening the panel. The [earlier work](../workflow-context/design.md) clarified the launch and placed a short overview first. A subsequent [candidate review](../workflow-context/technical.md#phase-5-measurements-and-evidence) succeeded. That result shows the workflow can work. Today the lead still has to open another document to discover the actual council question.

People should be able to start a job themselves, choose it from a menu or have an overseer assign it. Each agent should receive the procedure it can carry out, including how to invoke the next skill. The user should never need to paste the missing steps, name reviewers again or change their usual commands.

## What happens when I choose review

```text
Independent chat                         Author finishing create
/spec review checkout                    1 on Next sessions
         |                                 | send once, follow host rules
         |                                 v
         +------------------------> Independent lead in the project
                                    1. Register and gather inputs
                                    2. Invoke the whole-spec council
                                    3. Verify, correct and refresh
                                    4. Delegate to five specialists
                                    5. Verify, synthesize and save
                                    6. Report completion and publication
```

The lead sees the actual registration instructions and required inputs, the exact question from the review guide, the council skill and invocation, and what to do with its findings. The specialist instructions include how to build each brief and gather the reports. Ordinary steps require no search through the main skill. The council owns how it chooses and briefs seats. Each specialist receives its own lens, relevant user guidance, shared inputs and output requirements. A specialist cannot start another top-level review.

If the author types review in the authoring chat, the author sends once and stays out of the panel. An independent chat can lead directly. The launch must distinguish a new top-level chat from delegates within that chat. Codex forwards the user's exact words separately from author context and follows the result when observable. Claude Code sends without forwarding flags and reports the launch only. Never claim guidance arrived or a review finished without evidence. An uncertain launch calls for inspecting the existing chat before any retry.

Examples of honest results, using only verified facts:

- “Opened the independent review of checkout.” Include the existing link when available.
- “Review incomplete. Four of five specialists reported. The prior art report is missing.”
- “Review saved locally. Publication is still pending.”

## What changes by role

| Job | Common procedure | Difference that must survive |
|---|---|---|
| Execute the same code phase directly or as an assigned worker | Select work, check ownership, investigate, preflight, run the code council, implement, verify and hand off | The worker returns its assignment to the overseer. A direct owner follows the existing PR decision. |
| Oversee a crew from a fresh chat or after rotation | Read the live briefing, handle existing work, schedule and recover | A successor inherits scope, pauses, instructions, open questions and workers. A superseded owner stops. |
| Start a PR babysitter or resume one | Follow the assigned PR and checks | A hold survives wake-up. Choosing Draft starts no babysitter. |
| Create directly or continue from prep | Use the same design, phase agreement, writing and publication procedure | Reuse the agreed brief and research. Keep the current chat. |
| Invoke a nested skill independently or from a workflow | Use that skill's own selected mode and instructions | The caller supplies inputs, scope, required result and where control returns. A helper receives no parent authority. |

## Decisions

| Question | Choice | Alternative considered and reason |
|---|---|---|
| How much should arrive automatically? | Deliver the complete ordinary procedure for the resolved job, including its calls to other skills. | An overview plus links still leaves the agent to discover mandatory details. Loading every guide would bring back unrelated instructions. |
| Who owns the wording? | Use the packaged Markdown that the workflow itself follows. | Separate launch prompts or TypeScript checklists would need synchronized edits. |
| How should jobs start? | Use the existing request convention and host mechanisms. Share the selection and meaning of the job. | Requiring identical command strings would break host-specific skill loading, assigned workers and cloud execution. |
| When does a child receive details? | At its own invocation. Supply the parent with the actual call, inputs, expected outputs and handling of missing results. | Recursively including every child manual would duplicate context and blur responsibility. |
| How should the plugin track progress? | Keep current workflow decisions, evidence and handoffs. | A step scheduler would add persistent state and recovery obligations without solving an additional demonstrated failure here. |
| How do we know it works? | Check the instructions delivered and the resulting actions separately. | A successful launch, a file path or a green parser test cannot establish that a panel participated. |

## Boundaries

Keep approvals, publication scope, execution limits, package selection and host support intact. No new user commands, settings, standing permissions or approval rounds. No automatic retries of uncertain actions. No change to what qualifies a spec as reviewed on the board. Report a discrepancy between the record and actual participation. An instruction can make an obligation visible. It cannot guarantee the agent fulfilled it.
