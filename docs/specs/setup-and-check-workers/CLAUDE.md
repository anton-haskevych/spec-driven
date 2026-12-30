---
created: 2026-12-30T02:13:41-08:00
updated: 2026-12-30T02:13:41-08:00
status: prep
area: [tools, skills, tests]
domain: [spec-workflow, crew]
scope: [feature, bugfix]
---

# Setup and Check Workers Spec — prep stage

Reconnaissance in progress. See `product-brief.md` for the business intent and
`research/` for verified codebase findings. `/spec create setup-and-check-workers` writes the spec
body once recon is locked, and finalizes this metadata.

## Requested deliverables

- Two releases: first setup and checks on this computer, then the cloud. Release 2 begins with one real check on a cloud machine.
- An agent test in release 1: fresh agents get the new messages, and a script scores whether they take the right next step.

## For the plan

Anton approved the cut and the one-page plan on 2026-12-30 (https://claude.ai/artifact/YJAKuWrRwBuYN3d89bzjLK, private to him). All of it is here or in `research/`.

**Decided**
- The work kind decides who runs a phase: code, setup and check for a crew worker, `ask` and design not. One rule that every place reads.
- Each setup or check phase gets a branch and folder of its own. It never counts as shipping and never holds a PR. Only its spec documents leave it.
- `launch execute` from a crew's overseer names `crew launch` when the crew can run the phase.
- Setup saves what it is about to change before each outside change, in the existing hand-off note. A restarted worker looks first at what happened. Two tries without progress stop it, also when its commits can't be read.
- What a setup phase names is authorised. A `Gate:` task and anything beyond the phase still stop and ask.
- Cloud: checks go by themselves when the crew uses it, setup only when named, `cloud: false` never.
- A cloud worker reports evidence per task in its commit. It counts only while the phase is still of that kind.
- After-release checks start only when named.
- A phase with `code: false` and no kind is refused. The refusal names the command that sets the kind, and says to use `ask` if a person has to do it.
- The term "task phase" goes away.

**Rejected**
- Only removing the refusal: tested, the start then fails because the phase has no branch.
- Counting them as ordinary PR groups: tested, an open setup phase then blocks the PR.
- Letting a commit close these tasks: a queued tick could close a task that has since become a check.
- The overseer doing the work itself: it is tied up meanwhile, and nothing runs in the cloud.
- Guessing or mass-relabelling old kinds. A new system that tracks outside actions.

**Unknown**
- What a real cloud machine can reach. Only a fake cloud was tried.
- A check of code that isn't on main yet: its branch has to start from the shared branch. The rough version started from main.
- The restart rule for setup is designed, not tried.
- `saves-and-starts-never-get-stuck` is in prep and changes how a worker's start checks its folder.
