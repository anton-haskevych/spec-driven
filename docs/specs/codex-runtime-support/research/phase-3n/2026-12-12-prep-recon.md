# Spin-off routing recon

Rank 33, I. Two independent read-only Codex explorers traced launch and planning at 7e988346. Paths below are in skills/spec/tools.

## Seam

- Launch explorer. runtime/codex/interactive-controller-run.ts:103–122 and launch/interactive-request.ts:230–248 dispatch private operations before installed discovery. launch/continuation-entry.ts:55–73,85–110,185–198 assumes either PR or phase. launch/managed-terminal-state.ts:42–57 requires a branch and phase. A prep stub has neither a code group nor a phase.
- Planning explorer. runtime/codex/planning-entry-native.ts:29–75 requires an exact prep request and native skill on a fresh root. runtime/codex/launch.ts:21–45 builds different execute instructions. runtime/pilot-workspace.ts:8–29 requires a separate common directory. runtime/codex/planning-spin-off.ts:87–187 validates published material and hashes wave zero and waiting edges. The sender is optional for ordinary manual prep.
- Reuse launch/routing.ts:84–95 for host choice, launch/continuation-sessions.ts:8–27 for occupation, runtime/codex/interactive-port.ts:67–129 and interactive-terminal.ts:22–49 for one-shot named root and bounded send. Keep 4h review orchestration untouched.

## Testing estimate

tests/planning-spin-off.ts:19–71 constructs the first turn by hand. Feed recorded native inputs into tests/planning-live-cases.ts:30–79 instead. Register through tests/planning-prep-cases.ts and the existing pilot-workspace.git.test.ts loop. First red should be a blocked question for launch prep despite a published matching seed. Run only isolated Git cases through their registered functions. The enclosing file contains prohibited mixed checks. Check wrong actor, unavailable host, occupied clone, changed files and a lost reply.

Avoid expanding the 379-line planning-spin-off fixture or 444-line Git registry. interactive-request.ts has 248 lines, routing.ts 243, planning-entry.ts 241. Separate prep policy from transport and retain the existing launch and planning interfaces.
