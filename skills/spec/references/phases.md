# Phase rules

How to choose a phase's kind, what it waits for and what its edges mean. [Layout](layout.md) covers the files around it.

## Work kinds

Choose exactly one kind per phase by its result. Every task inherits it. Separate different kinds even when the same person does both. Link them only where one needs the other.

| `work` | Result |
|---|---|
| `design` | A draft, picture or mockup to agree before building, or an analysis the user asked for |
| `code` | A tested change to the repository |
| `setup` | An account, data, a switch or a manual release |
| `check` | One observation that decides what to build next |
| `ask` | Someone answers a question or receives a message |

The kind also decides who does it. A crew runs `code`, `setup` and `check` by itself in the background. A crew that uses the cloud sends code and checks there by itself, and setup only when somebody names it. Setup or a check that waits for a merge or deployment starts when the overseer names it. `design` needs a conversation and `ask` a person, so no crew worker gets them. Without a kind a phase with `code: false` starts nowhere. `cloud: false` keeps any phase here. Give it to a check that has to open a website, because a cloud machine reaches none unless its environment allows the host.

Write `code: true` for `work: code` and `code: false` for the other four. Read an absent or unknown `work` through `code`. Sort legacy no-code work by its deliverables when editing or reviewing it. Approvals belong only in design or setup. A kind alone never grants approval.

### When an analysis is the result

If the user asked for the comparison or recommendation itself, it's `design` and stands on its own. Name the alternatives, the evidence and what decides between them. “Keep the current one” is a full answer. It needs no later phase and no approval of its own, and it permits no build. Routine testing and passive waiting stay with the work they check.

### When a check earns a phase

Name one observation, who records it, the possible answers and what a later phase builds differently for each. That phase must explicitly wait for the check. A new plan refuses an unused check and the doctor flags existing ones.

If only a release exposes the answer, give the check `needs-merged` or `needs-deployed` on the shipping code. A release wait alone never justifies a phase. For routine release confirmation the [babysitter](../babysit.md#3-merge-and-report) looks once after merge.

Never plan elapsed time, a count of clean runs or repeated monitoring. If ongoing detection is itself the agreed goal, build a test or alert as code.

### Which phase waits

For every new or changed wait, ask what the consumer cannot build without the result. When code or design needs setup, a check or an answer, use `needs` and put the specific input or decision in `why` under the exact reference, including any spec name or range. Drop the wait if the answer changes nothing. Recheck consumers when a target changes kind.

If only the release depends on the result, put the wait on the setup phase that releases or activates the work. Leave the build free to proceed. Only shipping code can satisfy a new merge or deployment wait. Separate mixed ranges into ordinary and release waits.

## Phase edges

Each phase file starts with frontmatter that holds only hard constraints:

```yaml
---
needs: [3, competitions-content-publishing-safety#2]  # must be ticked first; local ids, spec#phase or a whole spec
needs-merged: [1]           # its work must be proven merged on the default branch, not just ticked
needs-deployed: [2]         # must be ticked and deployed (e.g. blue/green rollout)
same-files-as: [5]          # no logical dependency, but edits the same files: lands after 5, not alongside
pr: B                       # PR group; pr-opening.md's split comes from these (code phases only)
due: 2026-10-15             # optional; only for a real date
work: code
code: true
why: { "3": "CSV headers for the importer" }  # if phase 3 supplies the sample
playbook: growth            # optional; adds a project playbook to this phase's execute pack
cloud: false                # optional; needs a deploy, a tunnel or a person's computer, so no cloud worker gets it
---
```

- **Keep the kinds separate.** A logic dependency is `needs`. "Wait for the merge" is `needs-merged`: a green, held or closed PR does not end it, and the board records the proof itself when the PR merges. "Wait for the deploy" is `needs-deployed`. "Both touch `UserController.java`" is `same-files-as`, which is not a dependency. Soft preferences ("nicer if 5 lands first") stay as prose in the body.
- **Write `needs: []` for a phase with no dependencies.** Without declared edges, a phase follows the previous phase in a linear plan or all earlier phases in a partially declared plan. For design and code, skip setup, check and ask when inferring predecessors. Explicit waits and file conflicts still count.
- [Place and explain each wait](#which-phase-waits) on the phase that uses its result.
- **Deployed in files** is a marker right after the pointer on the ticked phase line in `progress.md`: ``- [x] Phase 2 — Aggregate → `phases/…` · deployed 2026-09-20``. `update` adds it with `spec.ts phase deployed` once the user confirms the deploy.
- **Parallelism is computed.** `spec.ts ready <name>` prints the ready set, the waiting phases with reasons, and the PR groups. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts ready <name> --order` prints the build order instead, read-only: batches that run side by side, the longest chain, the lanes (PR groups, ship-alone ones marked), `Ships alone?` suggestions, phases with no lane, same-files pairs and what waits on other specs.
- **A whole spec** (`needs: [gift-cards]`) works even before that spec has phases, e.g. a spec still in prep: the phase waits until the spec is finished (status `done`, `good-enough` or `abandoned`, or every phase finished). Joined code must also be live for inferred completion. Once its phases exist, narrow the ref to `<spec>#<phase>` when only part of it is needed.
- **Gates.** Pair `gate: design` on `work: design` with a task such as `- [ ] Gate: owner approves the mockup`. Make implementation wait for design via `needs`. Put `gate: outward` on `work: setup` with a `Gate:` task before the authorized publication, send or deployment. Keep approvals out of code, check and ask. The doctor warns about a `Gate:` box in explicit `work: code`. Preserve legacy gates until safely revised.
- **On the board** the edges are fields of the phase's record document (`needs` always written out, even when empty), set with `phase set`; the deployed marker is its `deployed` day. Writable refresh sets it after release, or `phase deployed` records a person’s confirmation of the whole phase. The record holds `why` alongside the waits. The frontmatter keeps `work`, `gate`, `code`, `cloud`, `due`, `playbook` and `shape`. `cloud: false` is only read there, from the default branch for a crew.
- **Checks.** The doctor and the spec-file check flag references that don't resolve, `needs` cycles, an unknown `gate:` kind (error) and a gated phase with no `Gate:` item (warning).
