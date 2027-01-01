---
date: 2026-12-31
spec-phase-at-review: "1 — The real check can be counted (nothing started)"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: facts-or-conclusions
---

# Review — facts-or-conclusions

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

The diagnosis is right and the direction holds: one owner, one start, nothing when nothing moved. The plan as created was not ready to build. All five specialists say "fix, then proceed". One question about the approach is open.

Council (4 of 4 reported): Linus Torvalds, SpaceX flight software, the plugin's daily user, developer experience. Specialists: 5 of 5 reported. Nobody is missing. The council's corrections were applied first (plan v7), and the specialists reviewed that version. No tests were run.

## Forks put to the user

**1. Should the check remember conclusions per spec, or facts from Git that never change?** Not answered: the question waited five minutes without a reply. It is open on the board at phase 6 and in `ledger/decision-what-the-check-remembers.md`.
- *Conclusions:* only the changed spec is judged, as the brief says. Needs stamps, rows per version, expiry and a way to know that a row is current.
- *Facts:* `seed.md` had decided it, and `design.md` left it out without a reason. Nothing goes stale. Each change goes through the whole board in memory.
- *Recommendation:* facts. Measured by the lead on the CRM board, PR half, read-only: 158 specs, 20 Git processes, 16 different answers, of which at most 6 can change.

## Resolved by the synthesizer

- "Has anything moved?" is a comparison (0.6 ms measured, 326 PRs), and not a counter kept by database triggers as Linus proposed. Less to maintain, and older versions can't bypass it.
- Two versions of the plugin keep rows of their own. Linus and SpaceX wanted "the newer one wins". Then a computer with only old sessions open would wait up to a day.
- Task 8.3 (a changed rule without a new number fails) is dropped. Linus and SpaceX: it stops harmless rewrites, and the mistake costs a day at most. The developer seat wanted a table of verdicts instead.
- "Main is still the one that was read": once from origin before the first try, then from the hub. The seconds between are accepted.
- Until phase 4 stuck work is looked at every 5 minutes, not every half minute, so that release A makes a real board quiet.
- A failed release is asked about every 5 minutes on its first day and then hourly. The plan had up to an hour at once, and phase 4 says that 2 or 3 minutes late is fine.
- Upkeep's second loop (file publication) stays. It repeats only when main moved, and main is what it reads.
- Phase 6 comes before phase 3. Phase 3 is split in three.

## Findings

### Applied

| Finding | Signal | Severity | Verified | Raised by |
|---|---|---|---|---|
| The project's stamp had no definition, and phase 2 is built on it | consensus | critical | yes | Linus, SpaceX, DX, lead |
| `owed` could never hold what phase 5 read from it: a row was written only after the merge had landed | consensus | critical | yes | Linus, DX |
| Without an owed merge an overseer is told to clear the wait (`crew/release-check.ts:68-73`) | consensus | critical | yes | Linus, then all specialists but prior art |
| A failed or timed-out Git call reads as "no" (`sync/live-policy.ts:40`, `plan/git-ancestry.ts:5`, `plan/merge-proof.ts:149-151`) and would be remembered | consensus | critical | yes | Linus, SpaceX, DX |
| The rules' number inside the stamp makes two versions undo each other's answers | consensus | high | yes, by reading | Linus, SpaceX |
| The stamp lacked a PR's draft state, merge day and end time (`plan/pr-sync.ts:44-52,78`) | consensus | high | yes | Linus, SpaceX |
| Main's tip in the stamp depended on the last answer | consensus | high | yes | Linus, SpaceX, DX |
| One outcome and one counter per spec for several releases | consensus | high | yes | Linus, SpaceX, DX, lead |
| A turn signed "starting" blocks 30 minutes when the child never comes up (`core/pid-file.ts:32`) | unique-insight | high | yes | SpaceX |
| The child would find the turn taken and leave, and a failed start keeps it | consensus | high | yes | adversarial, prior art, code quality |
| The settle's one text means can't run here, waits and failed. Default settings would start a process each round | consensus | high | yes | adversarial, integration |
| Release A forgets failures that heal on the next read today | consensus | medium | yes | adversarial, integration |
| Nothing tested that the answer is right, only that it is cheap | consensus | high | yes | daily user, SpaceX |
| A retry without network, and a changed policy that still stops it | consensus | medium | yes | principal, integration, adversarial, code quality |
| Who gathers was unsaid. A list of questions would be a second copy of the rules | consensus | high | yes | SpaceX, DX, Linus |
| Refused writes: remembered in one place, not in another | unique-insight | medium | yes | Linus |
| The words on the screen, a fixed list of reasons, told once | consensus | medium | yes | daily user, DX |
| `release_problem` also holds ordinary waits | unique-insight | medium | yes | DX |
| Phase 3 too large, phase 6 too late, `code-map.md` empty | consensus | medium | yes | Linus, SpaceX, DX |
| Removing `PreparedPlan` doesn't stop Git in a plan | unique-insight | medium | yes | Linus |
| The real ports are built in two places | unique-insight | medium | yes | code quality |
| The memo of PR #224 has more users than a board load | unique-insight | medium | yes | prior art |
| Task 8.5 measured from a checkout skips the release half | unique-insight | medium | yes | integration |
| Upkeep has a second loop | unique-insight | medium | yes | integration |
| "Each read of the PRs" had no time | unique-insight | low | yes | principal |

### Wait for the fork

They hold only if conclusions are remembered. With facts they fall away.

- **F1** (high, verified; principal, integration, code quality): phase 5 needs to know that a row is current, and technical forbids readers to work that out. A board load also sees unsent changes and specs in files, so its stamp would differ. The council's correction brought this contradiction in.
- **F2** (high, verified; adversarial, code quality): `unproven` with only PR numbers, and only for proofs that were asked for, misses an open task, a missing head and a PR for two phases. The overseer would read for good that a tick records it.
- **F3** (medium, verified; principal, adversarial): `addsNoCode` says "no" before it reads main or after. Only the second may set `main_tip`, or each move of main brings back what can't be proven.
- **F4** (medium, code quality, read by one reviewer): the purity test forbids hashing and `ownsPr` in a rules file. The gathering of a spec's facts has no file. Use `core/digest.ts` (prior art).
- **F5** (medium, verified; code quality): ten specs share one recorder, so nobody knows which was unsure.
- **F6** (medium, verified; code quality): "only kept answers, by its type" is no type yet.
- **F7** (medium, verified; principal, integration): PR documents need Git too, through `staleForDoc`, for specs with a branch of their own. Holds for facts as well, which store this answer.
- **F8** (medium, unverified in effect; adversarial): a spec that leaves the board can keep the project due.
- **F9** (medium, adversarial, inferred): the random comparison fails for facts found by time.
- **F10** (low, verified; integration): 3a uses the recorder, not 3.
- **F11** (low, verified; integration): the settle doesn't get exact merge times (`plan/record-seen-prs.ts:29`).
- **Prior art F1** (high, verified) is the fork itself. **Prior art F4** (medium): `recordOlderMerges` is a second judge of the same question. Phase 3b already asks for the proof.

## Rejected or unverified

- *A line while a backlog is worked off* and *"last checked at" on a release* (daily user): useful, asked for by nobody, and can be added later.
- *A way to check one spec right now* (daily user): a new command, and the next change or 5 minutes does it.
- *Move 6a to a spec of its own* (SpaceX, Linus): it ships alone as PR D already.
- *One write per spec* (phase 3's old note): each write is a fetch and a push. Ten go together, and only a refused batch is split.
- *`settle.ts` will pass the size limit* (code quality): a guess. Only the ports were moved out.
- Not verified: how low priority reaches Git's own processes (nobody checked), and that `owedMerges` covers all of `olderMerges`.
