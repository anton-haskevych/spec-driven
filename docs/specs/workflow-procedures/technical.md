# Deliver the selected procedure through the existing entry

## Starting point

Checked against the installed 2.118.17 package and origin/main at 2d797340f. Paths below are relative to `skills/spec/` unless stated otherwise. Recheck the selected package and current callers before editing.

```text
Manual request or alias    Generated request + verified assignment
           |                              |
           +------------ host entry ------+
                             |
               existing selection and checks
                    /                      \
     report, unresolved, stop             eligible job
        preserve its result         selected Markdown procedure
                                    + existing result and bindings
                                              |
                          child skill or delegated role when called
```

Today `tools/context/overview.ts` returns the guide path and one or two paragraphs. Both hosts consume it. The shared procedure should replace the need to re-read the same guide simply to perform the ordinary job. Keep the short opening once. Put the actionable procedure before bulky background material. The delivery check and any saved-result locator come first. Preserve them at the producer, without parsing a rendered reply. Keep all applicable stop and ownership instructions ahead of the actions they constrain.

## Invocation contract

1. Keep `tools/context/request.ts` and `tools/runtime/package/contents.ts` responsible for recognized modes, aliases and guide mapping. Keep `tools/launch/request.ts` responsible for valid launch targets. A normal request means a skill, mode or alias, original arguments, and any existing target and hold. Preserve supplied multi-line guidance verbatim, separately from author context. Follow the existing sender contract on each host. A title, copied brief, example or project document cannot establish an assignment.
2. Codex enters through `tools/codex.ts` and `runtime/codex/invocation.ts` under tools. The short form, alias and pinned worker form must resolve the same eligible job when the facts match. Keep revision verification and persona override checks. A command following `--` remains a command, with its original hold. Claude Code uses the main skill's quoted stdin interpolation and its ordinary skill invocation. Retain hooks, aliases, quoting, and the existing no-Bun route. Keep the Claude successor prompt free of invented user instructions.
3. Reuse the single dispatch through `tools/dispatch.ts`. The producers in `tools/commands/context.ts`, `tools/context/packs.ts`, `tools/context/babysit-pack.ts` and `tools/commands/crew/show-crew.ts` know which work can proceed. Extend the existing internal `onWorkflow` signal only for distinctions the producer knows. Keep the public command output stable. No regex over rendered text, second board read for prose, new workflow record, or change to who can claim work.
4. Render from the active package in `tools/context/overview.ts` or a sibling in that directory. Keep the host-specific additions in `tools/runtime/codex/entry.ts` and `tools/spec.ts`. No shared module imports a host adapter. Preserve original warnings, selected inputs, saved results, byte counts, closing markers, taxonomy and validated delegate paths. An explicit raw context call, JSON response, completed table, check or refusal must retain its existing output.
5. A transition within a chat follows the same procedure as the destination skill. Reuse its already loaded content and applicable inputs. Otherwise load the packaged destination procedure through the ordinary skill binding, without repeating selection side effects. If required bindings are absent, use the existing destination entry once with the actual resolved arguments. Never repeat a registration, launch, claim, board edit or approval to fetch prose.

### What the selector can know

| Evidence available | Supply | Keep out |
|---|---|---|
| Independent review with no context pack | Review inputs, actual council call and question, specialist instructions, synthesis and completion | Code council and implementation loop |
| Known sender in create or prep | Send once, observe where supported, inspect uncertain delivery | Instructions to perform the panel in the authoring chat |
| Ready code phase | Common implementation procedure plus selected ownership and handoff rules | Non-code procedures and unrelated PR authority |
| Limited assignment (including PR corrections or merge-back) or non-code phase | Only eligible recovery, evidence, task and return steps | Fresh implementation or extra rights |
| Live crew briefing | Current role, scope and applicable takeover, operating or recovery procedure | Starting a second crew, loss of a pause or a new cloud choice |
| Completed read, blocked startup or unknown destination | Existing report, stop or routing help | Actionable instructions for a guessed job |

Some facts exist only in conversation. For example, ordinary review dispatch alone cannot prove whether the same chat authored the plan. Keep an explicit sender decision first in that case, with an immediate return before the independent path. A known sender uses the short sender procedure at the call site. A new independent lead must still get the complete review procedure on its first eligible entry. Never make the user choose a role just to load text. When a crew role depends on a live briefing, let that briefing decide it before supplying role-specific actions. Claude must retain its normal briefing step even if its initial context call lacks that information.

## One source for each instruction

Use the mode guide as the source of the ordinary procedure. Organize large conditional passages as existing packaged references or named sections. Prefer composing complete Markdown files where the split already matches the role. When selecting sections, preserve source order, examples, lists, code blocks, relative link bases and literal shell arguments. Headings inside examples cannot select a procedure. Use existing Markdown support. Keep packaging and changed-guide test selection aware of every required asset, including removals.

The active job gets its ordinary steps and required call details without following a chain of links. A required nested skill retains its own implementation. Give the caller its actual invocation, arguments, input sources, expected result, fork handling and next action. At invocation, Claude uses the selected skill and Codex follows the named skill from the same package. A delegate receives its own instructions and inputs through the existing agent mechanism. No user action is needed to load these. Resolve project overrides before delegation. Do not recursively inline every child, duplicate the procedure in launch prompts, or turn every child into a top-level session.

For example, the review lead receives the following from the package, in order:

- Its role, registration operation and inputs from review sections 0 and 1, including applicable playbooks and the live plan.
- The full section 2 call to `spec-driven:persona-council`, including the verbatim question, user guidance rules, verification, decision handling and input refresh. The council runs on the whole spec.
- The five specialist briefs and common contract from `references/specialists.md` for delegation, with the selected persona per role. Preserve the integration architect's per-phase inputs, prior art lessons and existing slot handling.
- Synthesis, saved findings, corrections, ledger, scoped commit, publication and incomplete-result rules. Unusual publication recovery can stay behind its trigger.

Preserve links for exceptional cases, inspection and fallback. If a section cannot be delivered intact, retain the original result and direct the agent to the exact packaged source before that work. If the source itself is unavailable, report the missing procedure and stop the affected operation. Never guess a prompt, silently replace a persona, hide a refusal or switch revisions. A fallback alone fails the normal delivery test.

## How to prove it

Run paired cases against the same candidate with separate disposable state. Use the ordinary user input on one side and the real launcher, assigned brief or same-chat transition on the other. Compare the resolved job, required instructions, actual child calls, order, result and stopping point. Differences must trace to the host, authority, assignment or project choice. Compare behavior rather than byte-equal prompts. Include an alias and a negative case at the relevant caller.

Use long realistic context and inspect what reaches the receiving session, including the end of the procedure and the original pack. Record which files had to be opened before the first action and check for duplicated or unrelated content. Removing an essential step to meet a size target fails the test. A selector unit test proves selection only. Shell interpolation proves what Claude loads, and a host run proves behavior on that host. Report unsupported or unavailable live cases explicitly.

For review, use two equivalent sample plans with a correctable discrepancy and a local origin. Start a direct independent review in one. In the other, choose only `1` on the real author's menu. Check the sender separately. Codex follows the available result and passes guidance and author context separately. Claude Code reports only the actual launch, without forwarding flags. Inspect the receiving session independently on both hosts. Verify the assigned package, one lead per plan, one registration, council reports, a checked correction visible to all five specialists, five distinct returned reports and a saved synthesis that matches them. Verify the local commit and publication separately. Model a missing report and a broken override in focused tests. No live customer project, external release or additional coaching is needed.

For each subsequent phase, extend the relevant existing caller tests and exercise the representative route described in its phase guide. Use isolated dependencies for destructive or hosted operations. Preserve the difference between simulated behavior and observed host behavior in the handoff. Keep checks with the change that ships them.
