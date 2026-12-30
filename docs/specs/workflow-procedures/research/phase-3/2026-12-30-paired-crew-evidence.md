# Phase 3: what each host delivers

All of it comes from tests through the hosts' entries and the real hub. No live session ran on either host: this machine has no Codex, and a cloud worker may not run the plugin's own commands.

## Claude Code, through `spec.ts`

| Case | Loading the skill | The one call it names |
|---|---|---|
| Owner of a paused crew, successor open | The briefing step, no guide | Common guide, one-spec rules, briefing once |
| The successor a rotation started | The same | Takeover, common guide, one-spec rules. Its `crew start` keeps the pause and the limits |
| The old owner after that | The same | Takeover rules alone. A launch is refused |
| Failed transfer | The same | The owner goes on. The late chat gets only the refusal |
| Handed off | The same | Takeover first, for anybody |
| New crew, one spec or board | The same | Its start, then the operating guides |

The plain `crew overseer` prints what it did before. The takeover of a named crew takes about 26,000 of the 29,000 characters used. With a longer briefing the last guide is named instead of shown.

## Codex, through `codex.ts`

`oversee-crew alpha`, `oversee alpha` and the alias give the same answer from one `crew overseer`. The successor and the late chat behave as above.

## PR sitters

- The request a crew generates and the typed one give the same answer on Codex: `babysit.md` whole, beside the pack. Claude uses the same renderer. Its generated prompt is the ordinary command.
- `babysit alpha B hold`, `babysit alpha B HOLD` and `babysit alpha hold` are refused at the merge before anything but the PR is read. `babysit hold B` sets no hold.
- A hold saved with the launch shows in the pack and stops the merge without the word.
- An open phase or an unknown group gives no procedure.

## Cloud

The brief for each provider holds its own instructions, the plan check, the reviewers' brief, the review of the result, the branch and the checks. It names no board, claim or PR command and no skill.
