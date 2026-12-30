# Phase 5: council on the plan (2026-12-30)

Three readers looked at the source first and the plan second: design and layers, failure modes and proof, the receiving agent. All three keep the shape of the plan.

## Adopted

| What changes | Why |
|---|---|
| A mode's own guide is the default and only the files beside it are listed | A new mode can't be forgotten |
| An assigned worker without a plan gets a stop | *Preconditions* would send it into prep |
| No name, a name without a plan and a babysitter without a spec each get their own line | Preconditions needs a name |
| "Empty" is decided inside `contextPack` | Notices and the source warning are added later |
| Files that don't fit are dropped from the end and named, by the rule crews already had | Second use, so it is shared |
| The missing guide still throws and exits 1, with what was read behind the stop line | Notices are marked as told once they are read |
| Handoff gets the taxonomy in Codex | It runs update, which can write a status |
| Codex enters for prep and for a missing taxonomy or delegates, as before | The plan's wording had dropped them |
| An automatic pick enters `execute <spec>` | Its pack chooses the phase |
| A context-only pack is checked again before building on it | Tasks and owners can change in between |
| Handoff runs update from its second to its seventh section, also when a tick completes the phase | One report, no way back into handoff |
| The new test is selected by every mode guide | `verify` skips other tests once one was edited |

## Not adopted

- **Changing the text for a bare `execute`** ("run its `next` sub-command"). Unresolved answers stay as they are. `SKILL.md` and Codex's page have the rule.
- **Skipping a review row of a plan this chat wrote.** The rule for authors already covers it, and changing what is picked is another decision.
- **Dropping the check that `SKILL.md` names the delivered files.** The sentence there is needed anyway, and one assertion keeps it in step with the code.
- **Keeping execute's pack when its guide is missing.** A ready pack behind a stop invites work without its rules.
