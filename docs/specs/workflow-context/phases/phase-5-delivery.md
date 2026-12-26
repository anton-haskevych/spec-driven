# Phase 5 — Supply the selected overview automatically

**Goal:** Deliver level 1 overviews from the selected package through the existing startup paths.

**Outcome:** Both apps show the right workflow essentials before background material without another user instruction.

**Files to touch:**
- skills/spec/SKILL.md and skills/spec/tools/{spec,codex}.ts
- skills/spec/tools/context/overview.ts (new) and skills/spec/tools/runtime/codex/{entry,personas}.ts
- skills/spec/tools/{dispatch,commands/context,commands/crew,commands/crew/crew-commands,commands/crew/show-crew}.ts for initial result selection
- skills/spec/tools/context/{worker-startup,packs,babysit-pack,phase-block,in-flight}.ts and skills/spec/tools/runtime/package/candidate.ts
- skills/spec/tools/tests/{codex-entry,codex-candidate,skill-hook-wiring,context-startup,context-in-flight,workflow-parity}.test.ts

## Implementation guidance

Keep dispatch and host access where they already live. Use the recognized mode, shared opening text and existing response. Preserve the distinction between initial skill loading and later raw tool use. In Claude keep the existing stdin quoting and no-Bun fallback. In Codex do not add a second context call for the overseer. Avoid a second checklist in persona bindings. Preserve the named persona paths and project override checks.

Test with real guides plus a small fixture containing decoy headings. Exercise direct and alias review, no pack, verbose taxonomy, a worker, a rotated overseer, an unresolved request, exact reports and a refusal. Use harmless isolated callers. Compare selected text, ordering and retained warnings. Repeat the normal numbered launch against this candidate to check end-to-end interaction with B. Keep unsupported host outcomes explicit.

Check a missing worker ledger, changed owner or missing startup gate inside a retained pack, and a late successor. Preserve the refusal, saved-result path, byte count and recoverable handoffs. A healthy pack quoting a stop in project prose still receives its overview. Use the existing selection and startup facts. Keep persona lookup, capacity and gap reporting. Retire duplicate sequencing in the binding only when the guide is delivered. Assert presence before order in the delivered response so a missing council cannot pass as position −1.

Extend existing fixtures through startup. Pair paused or waiting execution with eligible work, and a missing or open PR group with a ready held group. Preserve inspection details, assignment-only completion, and holds. Test a provisional resume pack that resolves to review, with a broken override refusing before delegation. Check the original dispatch count and the closing pack marker with long output. Verify actual interpolation order on Claude, including taxonomy, in addition to the existing shell argument probe.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
