# Recon · phase 2, tasks 2.1 to 2.4

One wave of two explorers, checked against the source at `a92b69bd3`. Paths are relative to `skills/spec/`.

## The seam

A request reaches an agent through `withWorkflow` (`tools/context/overview.ts:66`), whole files only. Claude gets `SKILL.md` too. Codex gets the same blocks through `tools/runtime/codex/entry.ts`.

| Mode | Delivered whole | Opened later by the agent |
|---|---|---|
| card, idea | `card.md` | `prep.md` on promotion |
| prep | `prep.md`, `references/send.md` | `spin-off.md`, `writing.md`, `create.md`, `phases.md` |
| create | `create.md`, `references/phases.md`, `references/send.md` | `templates.md` at stage 6, after the phases were shown |
| spin-off | nothing, it is no mode | `spin-off.md` through links |

So a rule that has to work before the brief or before the phases are shown must stand in `card.md`, `prep.md` or `create.md`. `templates.md` is too late for it.

Where facts get lost today:

1. The brief bans technical words (`prep.md:114`) and names no other place for them.
2. The stub guide holds fixed prose only (`prep.md:78-93`).
3. A saved brief is continued from the brief and the snapshots. Stub and seed are not named (`prep.md:36`). Prepared create reads the same two (`create.md:27-33`).
4. Recon agents get the brief alone as their contract (`prep.md:176-181`).
5. Create overwrites the stub (`create.md:160`) and says nothing about its content.
6. Corrections: stage 1 keeps the final sentence only (`prep.md:55`). Later ones have no place, because snapshots are never edited.
7. The seed is sent at step 6 of `spin-off.md` with no rule on private details and no field for corrections or the scope of a limit.
8. No guide says that a requested comparison can be the last result. `phases.md:11` calls design something "to agree before building".
9. The phase template asks for "reasoning behind the planned approach" (`templates.md:167`), without evidence, limits or what would change the decision.

Binding decisions: the brief template stays as it is, no new artifact, no new user step, the approval stops stay, D labels as in `technical.md`. Inherited and open to change: wording and order inside the guides.

## Reuse

- `PLANNING` in `tools/tests/workflow-parity.test.ts:188-206` pins the order in which a guide's steps arrive, for both hosts. Extend it.
- `create.md` → *Cut what nobody asked for* already goes through everything the user asked for before the phases are shown. The comparison with the request belongs there.
- `doctorCommand(project, [spec, "--file", …], notARepoRunner)` checks a spec made of files without Git (`tools/tests/doctor-file.test.ts`).
- `createTree().spec(name, files)` writes a fictional spec. No complete one exists yet.

## Testing estimate

- **First test:** in `workflow-parity.test.ts`, the prep answer must reach "keep what the brief leaves out" before the stop at the brief, and create must reach the comparison with the request before the save. Command `bun test ./skills/spec/tools/tests/workflow-parity.test.ts`. Expected failure: the step is not found.
- **Second test:** the fictional catalog as a file-only spec with a comparison as its only phase passes the combined doctor.
- **Real proof:** agents on both hosts author from the fictional conversation. A phrase in a guide does not show that an agent acts on it.
- **Limit:** each answer stays below 28,000 characters (`workflow-parity.test.ts:182-185`). Prep has 964 left, create 834. Phase 1 edits `phases.md`, which counts in create, so leave room there.
- `templates.md` changes also need `plan-apply.test.ts`, which `verify` doesn't select.
