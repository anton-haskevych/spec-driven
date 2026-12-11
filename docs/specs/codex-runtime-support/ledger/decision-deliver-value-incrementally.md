---
kind: decision
applies-to: [general, load-bearing]
created: 2026-11-08T23:55:12-08:00
---

# Deliver useful Codex increments while retaining complete workflow parity

Anton first accepted the value-first council: “yeah, I want to prioritize the results and value and we could always do incremental improvements later”. On 2026-11-09 he approved reorganizing the full spec and clarified: “I want this full claude code workflow with the spec to be fully ported onto codex too” and “claude code experience should stay the same (or improve if you see clear improvements) but not cut any corners or features or regress”.

On 2026-12-11 Anton approved the five-level replan in place. It supersedes the old sequencing and PR groups. Keep completed 1 and 2, restore current compatibility in 2a and leave 5 withdrawn.

Anton then prioritized improving each session on this existing spec. The earlier plan made fresh pickup wait for planning and review. Those modes do not contribute to the next implementation chunk. The preferred order in [progress.md](../progress.md) now puts 4, 4c and 4d first. Run 2b in parallel, continue through 2c–2e, then combine both paths at 2f. Keep recon, preflight and the execution council throughout.

Phase 4d owns isolated execution, handoff and independently confirmed pickup. Phase 2f owns continuity on existing shared specs. Planning in 4a uses the shared operations from 2f. Phase 4b uses 4a’s plan and 4d’s fresh transition for independent review and the full isolated cycle. Managed launch (3) can proceed after 2f. Routing (3a) needs launch and review. Worker recovery, crews and parity enforcement follow.

At each handoff record lessons, outstanding work and the verified driver’s root, revision and checks separately from any source-only candidate. Use the latest verified build authorized for the next session, checking the loaded bytes before work. A source commit alone cannot replace installed proof. Keep the current session on its verified driver and preserve the host’s native update policy.

Default to the host that initiated a launch. Honor explicit switches while keeping native model and permission choices. Shared reads must not synchronize PR records. A distinct clone can still reach origin, so check every effect separately.

The first adoption boundary is an exclusive separate-clone pilot with a distinct Git common directory, explicit spec/phase/cwd and guarded unavailable actions. A sibling worktree or marker cannot protect it from legacy cleanup. Use existing context composition and explicit recall/validation; report restricted local handoff honestly. No clone/profile manager or second workflow copy.

Shared ownership/cutover, native hook trust/execution and worker lifecycle remain required before their capabilities activate. Those protections do not block isolated local use. Feature tests/native evidence and Claude regression checks accompany every enabled increment; all later features remain required here.

Rejected: finish broad infrastructure before useful work; call a fixture/read-only demo full parity; omit safety checks in shared state; rewrite tested foundations; drop daily Claude features. The approved alternative is safe, explicitly bounded adoption that can help finish the complete port.

Use existing native installation/update/release mechanisms and fresh-session recovery. No updater, custom retention, live personal install, auth copying, trust bypass, push or publication is authorized by the planning reorganization. Review rationale: ../reviews/2026-11-09-adoption-before-automation.md; earlier council evidence stays immutable.
