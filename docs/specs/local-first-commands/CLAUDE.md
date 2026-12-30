---
created: 2026-12-29T19:08:09-08:00
updated: 2026-12-29T19:08:09-08:00
status: prep
area: [tools, tests]
domain: [spec-workflow, runtime-integration]
scope: [improvement, refactor]
related:
  - fast-spec-operations: built the hub and background sender this spec makes every command use
  - fast-and-reliable-workflow: finished, narrowed single-plan reads that still visit every worktree
---

# Local-First Commands Spec — prep stage

Reconnaissance in progress. See `product-brief.md` for the business intent and
`research/` for verified codebase findings. `/spec create local-first-commands` writes the spec
body once recon is locked, and finalizes this metadata.

## Requested deliverables

What Anton asked for on 2026-12-29. Keep every label through planning and revision. The rule comes from spec-knowledge-preservation, a draft that was not on main yet: a fresh worker must find the request, the reasons and the evidence here, without this chat.

- [D1] Map one plan change from the request to where it ends, with the time spent at each boundary.
- [D2] Planning commands answer in under a second, also under heavy load. "If you are just syncing the information, we are not doing any heavy computations here."
- [D3] Cost does not grow with the number of worktrees. "What if we have 100, 200, 300? You see this O(n) problem."
- [D4] Look past the one slow command: find the other commands and workflows with the same fault.
- [D5] Ports and adapters, so SQLite serves "fast testing, verification, and things running in general", and mirroring to GitHub runs elsewhere.
- [D6] The local mirror is checked regularly for being up to date, "like every action hook or time polling, just making sure that we are not missing anything".
- [D7] Local and cloud workers both work with it. Cloud workers "are controlled by a local overseer in local hooks. We need to make sure that we have that integration properly set up."
- [D8] Lint and custom rules enforce it "so that we don't get rot back". "Nothing else is allowed except this one approved path of doing things."
- [D9] Efficient scanning where scanning stays. "I'm pretty sure our listing scanning is not efficient enough."
- [D10] The main target, in his words: "What if you have 6 overseers working on separate specs? Let's say 3 of them are separate specs, 2 of them are closely related, and the third one is something they're not sure about. They all communicate with each other, and each of them has 1 to 3 phases running in parallel, blended, whether it's a cloud or local environment. We need all of them to be fast and performance-efficient, not consuming too many resources."

## What is decided and what is only proposed

**Decided by Anton:**
- The team may see a change late: "Even if he sees it 2 or 3 minutes later, it's not a huge issue."
- He accepted the keep and cut list ("I kind of agree with your plan, yeah", then "go"). Keep worktree facts in the hub, local saves with later delivery, and separate local and remote access. Claims, cloud starts, merges and releases stay live. No local server, no full copy of GitHub, faster code pushes later. He first suggested a small server himself. The reason for leaving it out is that every session already shares the SQLite file. Reopen it if research shows SQLite with a helper process started on demand cannot keep the mirror fresh.

- Overseers may message each other freely. The agent had proposed "direct messages stay for decisions" (wave 2 snapshot). Anton turned that down on 2026-12-29: "No, no, no, no, it's fine. You're being overly strict." Shared status in the hub is there so nobody has to ask, not to stop anybody from asking.

**Proposed by the agent, open to better evidence:**
- Refresh when the mirror is over 30 seconds old. The number is a guess.
- Dropping the temporary claims and the LFS hook from the push of a plan change. What the claims protect must be covered first.
- Comparing work at 3 and at 300 worktrees and specs as the test for growth.

**Corrections to earlier statements:** Git LFS explains the failed push and not the two minutes, which are mostly worktree scans. A busy Mac is not the main reason `status` takes over a second: it loads every spec to show one.

**Wrong numbers in the wave 0 snapshot:** its medians for `ready` (116 s), `plan apply` (83 s) and `trees` (25 s) come from calls that also ran other commands. Don't plan from them. Measured alone on 2026-12-29 with 2.119.1 at load 40: `ready <spec>` 1.2 s, `board ready --for me --json` 8.4 s. `plan apply` and `trees prune` have no clean measurement yet.

## Words

Hexagonal architecture: commands use ports, adapters do the outside work. Deny by default: only listed folders may call Git or GitHub. Read model: the hub's local copy that commands read. Transactional outbox: changes saved locally, sent later. Fitness function: a test that fails when the architecture is broken. Ratchet: the list of old violations only gets shorter.
