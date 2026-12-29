# What the gate catches

The selector test first failed with six missing suites on an unrelated edit. The mandatory set now includes the two revision callers, continuation, the package imports and both guide checks. Other unit tests keep the existing selection policy. The candidate check reads the shipped sources. The package dependency walk uses the same runtime scanner as the module graph. A synthetic helper loading the development parser or selector is rejected.

The linked review runs through the Claude entry function and the Codex review alias. Both delegate to dispatch. Guide and command checks import dispatch directly, so the Claude entry no longer re-exports it. There is no extra guide or installed checker.

I made two temporary changes separately and ran the normal test step, `bun scripts/phase-tests.ts`, directly with no editor feedback. Both changes passed direct lint and the test step exited 1 each time.

- A helper in crew/short-command.ts imported a private decision with a folded string. The public workflow check printed `crew/short-command.ts → plan/revision/decision.ts`. This run also exposed duplicate diagnostics for Bun.spawn that crowded out one file in a three-line hook response. The pure rule already prohibits the Bun global. The Git selector now leaves that diagnostic to it. All 34 hook and lint cases passed.
- Ignoring completion mismatches after the sender drained made the caller accept a missing completion. The continuation case failed. With the check restored, only marker 8 waits, marker 7 stays outstanding for another spec and the same continuation resumes at the new tip with matching evidence.

I also made cleanup depend on a sweep that had not happened yet. The five-worker lost-reply case failed on duplicate delivery. After restoration, the ten focused files passed 80 cases, including both crew arrangements. These mutations are absent from the shipped tree.
