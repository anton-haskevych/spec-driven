---
kind: decision
applies-to: [phase 5]
created: 2026-12-30T03:40:00+00:00
---

# Create's templates arrive at the write step, not at entry

Everything creation needs is about 40,000 characters. Claude shows 30,000. The templates are used only after the user agreed on the design and the phases, often hours later, so `create.md` §6 makes the agent read `references/templates.md` whole at that point. `archetypes.md` is read while phasing. Entry delivers `create.md`, `references/phases.md` and `references/send.md`.

A change of mode inside a chat reads files and passes the entry only for what no file has. `SKILL.md` → *Changing modes in this chat* and prep's Stage 6 name the files. When a file joins `BESIDE_ITS_GUIDE`, `procedure-coverage.test.ts` fails until *Changing modes* names it too.
