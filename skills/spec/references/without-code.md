# Work without code

For a phase whose [work kind](phases.md#work-kinds) is no code. [Start the phase](start-phase.md) first. No recon, preflight, council, TDD or production commits.

| Kind | Evidence to record before calling it done |
|---|---|
| Design | Link the draft and record the agreement the plan requires. A draft alone cannot satisfy an approval. |
| Design, a requested analysis | Link the saved comparison with its evidence and recommendation. It needs an agreement only where the plan has a `Gate:` task. |
| Setup | Verify the account, data, switch or manual release. Record what changed and when. |
| Check | Look once, record the observation and say what to build next. |
| Ask | Record the answer or confirmation the message reached its recipient. |
| Legacy no code | Verify the listed deliverables. The phase still holds the spec open. |

1. **Load what the spec points at.** The phase entry, plus any skill or playbook the spec's `CLAUDE.md` or the phase names for this kind of work. Follow its rules.
2. **Split the open items by who can do them.**
   - **Items you can do here** (draft the copy, build a shareable page, and in setup and checks the account, data, message or look the phase names): do them and save the result where the project keeps it.
   - **Items only a person can do** (record, meet, approve, use an account you can't reach): tell the user what each needs from them, in one short list. A crew worker parks them. Tick one only when they report it done, with the evidence they give.
3. **Tick with evidence.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase tick <spec> <phase> <task> --evidence "<link, date or file>"` refuses anything that isn't evidence. Approvals follow the rule for a `Gate:` task. Without Bun, write that line by hand.
4. **Setup and checks have a branch of their own.** Only spec documents leave it for main. Other files stay on it and don't ship, so commit them and name them in your last message.
5. **Found code work?** Use [update](../update.md#new-work--add-or-split-a-phase) to separate it. Add a wait only for a required input.
6. **End** after this phase, or when only people can go on. Open with SKILL.md → *Reports*, then follow [handoff](../handoff.md). A crew worker ends as its rules say.

Code is built when its tested changes are pushed and its tasks ticked. On the board, call it merged only with merge evidence and live only with release evidence. Setup holds the spec open. An ask or a check nobody needs can remain after closure. Name it explicitly to finish it when the pack permits.
