# Picking up where someone stopped

Anton and Taras work in different apps, often on different computers. A successor needs the last note, open questions and any saved edits. A person looking at the board needs to know which work can safely start alongside it.

A Codex worker completed four tasks and stopped before finishing because even clearing an absent note reported conflicting authors. A second failure affects either app. If someone replaces the note while a clear is being sent, the retry can remove their replacement. [Both failures were reproduced](research/2026-12-25-wave-1-session-boundaries.md).

## Handoff

```text
Worker saves or clears a phase note
  ├─ no change                      → done, no new write
  ├─ conflicting writer             → explain, leave the phase alone
  └─ save locally with author       → close normally, send in background
       ├─ same note still current   → apply once, then give back the claim
       ├─ change already arrived    → acknowledge once
       └─ someone changed the note  → keep their note and retain our draft locally
```

| Situation | What the agent sees and does |
| --- | --- |
| Clean boundary, including a second clear | “Phase 2 has no hand-off note.” If a clear still awaits delivery, show that too. Continue to finish without queueing a second clear. |
| A successor updates or clears the previous note | “Phase 2 · note saved here, not sent yet” or “Phase 2 · cleared here, waiting to update the board.” Report delivery only on confirmation. |
| Replacement arrives during retry | “Phase 2’s note changed. The newer note stays. Your draft is saved on this computer.” For a clear, explain that it did not apply. The next session can recover the full change through local record status. |
| Author evidence conflicts | “Phase 2 has conflicting writer details. Nothing was sent for this change.” Preserve the original work, identify the affected change and surface it through ordinary status. |
| A genuine version mismatch | “This session runs an older plugin. Restart it to continue.” Never name an unrelated current worker based on its ID format. |

The phase owns the note. A successor can clear the predecessor's note. An older clear cannot erase a replacement, even with the same text from a different author. Questions remain separate. The worker that records an answer may differ from the person who approved it.

## Continuing work

| Request or evidence | Result |
| --- | --- |
| A teammate holds the phase elsewhere and nobody asked to take it | Show the holder and leave it alone. |
| “Continue” after a quiet hour | Pick up the branch and show progress, the last note, questions and saved edits. Offer restoration once before editing. |
| “Continue” with fresh phase activity | “Taras may still be working on phase 2. Last sign 12m ago, a task completed. Ask first, or say ‘take it over’.” |
| “Take it over” from the person | Keep the deliberate override, tell the displaced holder and preserve their folder. Existing protections for unknown local workers still apply. |
| “Continue” immediately after being told the phase changed hands | Continue the conversation. Name the holder before asking about taking work back. |
| An assigned worker encounters a competing claim | Park and ask. Replacing an overseer remains a different operation. |

A recent change on another spec can appear as session activity. It supplies no evidence of progress on this phase. The [December 22 decision](../fast-spec-operations/technical.md#L273) defines the five relevant signs.

## Board

```text
Phase holders
  Labels · phase 2 · Taras · Claude Code · other computer
  Receipts · phase 1 · Anton · Codex · last reported 4m ago · current activity unknown

Ready
  Prices · phase 3 · shares files with Labels
  Import · phase 1 · no known file overlap
Some Codex sessions could not be checked. Parallel work is unconfirmed.
```

Show uncertainty also in a single lane. With complete evidence the existing star marks a safe row. A busy folder and a file overlap can both be true. A registration without a claim can identify a review without inventing a phase. Keep a single matching worker and claim together across the board, the page and assignment summaries. No new page actions.

## Decisions

| Choice | Alternative considered | Reason |
| --- | --- | --- |
| Ship the handoff correction alone | Wait for a general identity rewrite | The current worker is stuck. The board and pickup can ship separately. |
| Build attribution from the verified writer | Strip prefixes or change question labels everywhere | Crew keys, human answers and cloud launch IDs each serve a different purpose. |
| Compare the note that the writer saw | Compare clocks or the whole phase | Clocks tie and drift. Completing an unrelated task must not invalidate a note. |
| Use the existing local writer compatibility check on incompatible saves | Let an old sender guess at new fields | Old senders can drop protection or the entire change. A read or an empty clear needs no transition. |
| Preserve the original change and explain conflicts | Silently retry as the sender or discard the full text | Another session can deliver work without becoming its author. |
| Compare the holder on its machine and keep the existing claim lease | Trust a short ID or the latest claim alone | After refresh the latest claim may already belong to a successor. |
| Keep the person's two levels of instruction | Always ask or always proceed | A quiet handoff needs no extra turn. The person can still overrule a warning. |
| Show observed sessions and qualified recent reports separately | Treat an empty daemon list as proof every app is idle | Desktop can be absent from that list. A last write is useful even when current activity is unknown. |
| Explain overlap independently of eligibility | Clear the global warning or change crew coordination | The board can name a known conflict without granting permission to start. |
