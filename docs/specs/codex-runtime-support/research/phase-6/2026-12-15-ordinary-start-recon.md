# Phase 6 ordinary startup recon

Two read-only explorers traced public entry and crew delivery. Paths below start at skills/spec/tools.

## The seam

- runtime/codex/ordinary-work.ts:73–99 uses word zero for scope before runtime/codex/ordinary-context.ts:97–130 accepts every word as a spec and discards local claim inference. context/request.ts:48–58 recognizes phase hints. commands/context.ts:98–113 resolves claims before changed files. ../native-entry.md:19 repeats a request after placement even if the new tree has no identifying changes.
- commands/join.ts:69–76 writes and reports warnings. commands/crew/spec-branch.ts:59–79 treats every warning as a conflict. plan/join-copies.ts:11–17 loads entire historical plans, plan/join-tasks.ts:21–41 imports even old matching ticks and plan/upgrade.ts:53–65 sees PR state before reducing it to text.
- crew/spec-branch-start.ts:27–36 rejects any prior default branch. trees/acquire.ts:27–38 reuses local branches. pr/groups.ts:61–85 supplies lane bases and the final head. commands/crew/tick.ts:95–128 closes workers before refill.

## Reuse

Keep shared context inference and scope the subsequent commands to the resolved name and phase. Use the shared layout and create-only push. The Phase 6b fixes are on main in e234e773. Keep their packaged continuation, review and real Git release cases.

## Testing estimate

In tests/ordinary-commands.ts:29–43 use the initial checkout fixture with a sole untracked spec. Run bun test skills/spec/tools/tests/codex-packaged-entry.git.test.ts -t 'ordinary aliases'. Expect phase 2 to select checkout, currently it looks for phase. Continue after placement with a claim and check wrong-phase refusal. The 343-line parent already delegates this case. Extend tests/crew-ordinary-git.ts:20–175 with a historical branch and untouched old plan. It drives local Git with simulated daemon and PR service. A real Codex worker and its successor still need separate observation.
