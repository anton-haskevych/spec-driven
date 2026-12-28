---
date: 2026-12-27
spec-phase-at-review: "1 Publish one spec from a shared checkout"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: first-attempt
---

# First-attempt publication and handoff

*Source of record. Do not edit. The review applies actionable findings to the spec and ledger.*

## Summary

**Fix then proceed.** All five specialists returned that verdict. Four council seats reported first (simplicity, flight software reliability, end user and developer experience). The lead checked their claims and corrected the design, technical contract and four phase guides before the specialist pass. Three helper slots required waves in both rounds. No reports are missing.

Reviewed main at `8b6f88a1`, card c38, live plan v4. All 11 open tasks deliver tested code. No pending approvals, parked questions, assignments, outside waits or missing work kinds appeared. Phase 3 consumes phase 1's scoped proposal and receipt. Phase 4 consumes phase 3's coordination and classified result. Neither needs a separate observation phase. No graduation candidates. No implementation, release or live failure reproduction was part of this review.

## Forks put to the user

None. The user already chose four releases with A and B first. No specialist challenged the approach. No new deliverable or change to another spec is needed.

## Resolved by the synthesizer

- Keep the bare named invocation and reuse the agents' existing companion-path convention. No extra turn for the person.
- Pair accepted local and remote versions per scope because the isolated commit has different ancestry.
- Compare changes within a selected plan so a fresh edit cannot carry an old completion with it.
- Use the destination turn before competing branch reservations. Preserve the existing sender and launch responsibilities.
- Keep ship order in release instructions. No artificial build wait on B.

## Findings

Evidence paths are relative to `skills/spec/tools/` unless stated otherwise. Verified means the lead checked the present source and the plan. Failure scenarios describe the consequence of leaving that behavior in place.

### 1. Carry the authorized files across commands

**High · verified · consensus · DX council and all five specialists.** `commands/publish-docs.ts:8-17` reads only the name. `close/scope.ts:61-63` normalizes companions and `close/points.ts:108-110` loses them. A prior commit command cannot supply the publisher's arguments. In A pass and validate repeated exact `--also` files for direct sends and finish, including both ends of a file card move or a spin-off's file edge. Keep that scope in recovery and close. Exercise the actual arguments.

### 2. Capture before unrelated refresh or resolution

**High · verified · consensus · principal, integration, tester, DX council.** `dispatch.ts:92-95,127-135` refreshes before named publication. `commands/session.ts:37` and `publish/sync-main.ts:113-117` can report another plan's conflict. `skills/spec/review.md:19,230` routes that into resolution and a publication warning. Capture locally before optional network work. Distinguish stale inputs from publication, and route only the requested conflict to its resolver. Keep freshness and authority checks that matter to the request.

### 3. Resolve without publishing mixed history

**High · verified · consensus · integration, tester, quality.** `publish/resolve-docs.ts:106-155` accepts other spec paths and requires the old side as an ancestor. `publish/resolve-docs-sides.ts:41-54` catches up the checkout and `publish/save-send.ts:86-88` skips hooks. For isolated A saves, carry the captured round, validate the resolved changes and build the same checked sole-parent proposal as a clean send. Extend the main conflict case in `tests/publish.git.test.ts:280-295` with a changed local HEAD and a second spec.

### 4. Limit the actual push

**High · verified · consensus · principal, prior art.** `skills/spec/references/send.md:12` and `skills/spec/handoff.md:155` offer a raw push without Bun. A named mixed save must stay local if safe publication is unavailable. `publish/save-send.ts:86-89` also lacks the extra-ref suppression used in `publish/push.ts:79-88`. Use `NOTHING_ELSE` from `core/remote-push.ts:12-13` with normal hooks to prevent configured tag or submodule sends.

### 5. Recognize acceptance across different commit IDs

**High · verified · consensus · simplicity, reliability and end-user council, tester, prior art, lead.** `publish/save-attempt.ts:70-71` clears progress. `publish/snapshot.ts:97-131`, `close/gather.ts:107-125` and `workspaces/changes.ts:73-86` rely on branch history. Store the local and remote pair before clearing the attempt. Use the accepted local version as the actual comparison base for each covered path. A peer's later line edit must survive a second local edit elsewhere in that file. Recognize settled paths in close and unsaved warnings, keep newer edits open and exercise failed reads in `tests/close-gather.test.ts:80-85,143-170`.

### 6. Identify moved or missing copies

**High · verified · unique-insight · simplicity council.** `plan/join-copies.ts:15-20` takes the first folder or skips it. `core/spec-folders.ts:35-61` discovers live markers. In B include historical and present literal paths, carry the actual folder identity and preserve both refs when a deletion or duplicate cannot be resolved.

### 7. Import only new evidence

**High · verified · consensus · tester, quality.** `plan/join.ts:62-79,113-125` hands entire selected copies to `plan/join-tasks.ts:21-43`, where any matching tick wins. Main can reopen Alpha while an older copy changes only Beta. Compare the plan with its branch point before matching and validating obligations. Keep Alpha open and import Beta. Protect genuine disagreements, evidence and gates.

### 8. Measure the work avoided at the caller

**Medium · verified · consensus · reliability and DX council.** `commands/join-tidy.ts:31-45,63-66` discovers holders before computing edits. `tests/join-command.git.test.ts:31-32` substitutes only the sync runner while `workspaces/scan.ts:87-89` uses the async runner. Observe both in the existing join case. Already tidy means zero holder scans and zero remote branch lookups for holders.

### 9. Coordinate before a local sender can fail

**High · verified · consensus · simplicity and reliability council, quality.** `publish/save-attempt.ts:47-75` holds the folder through delivery. `workspaces/main-folder-turn.ts:10-32` waits ten seconds and `core/remote-push.ts:15-16` allows ten minutes for hooks. Shorten folder ownership in A. In C take the destination turn before a competing reservation in `publish/publications.ts:32-41`. The runner is synchronous and the sender uses the process ID (`core/run.ts:54-64`, `core/pid-file.ts:30`). Interleave distinct identities at a resumable boundary, without sleeping or nesting blocked calls.

### 10. Stop terminal sends at the first result

**High · verified · unique-insight · DX council.** `close/finish.ts:34-41` permits a second round and `tests/close-finish.test.ts:83-85` checks membership only. Keep recovery for partial progress, classify the target ref once and assert one actual send, one terminal result and retained ownership on refusal.

### 11. Bind every release path to current work

**High · verified · consensus · reliability council, integration, tester.** `sessions/closings.ts:51-81` can replace, select and drop a closing by session and phase alone. `sync/give-back.ts:46-78` checks a head or copy. `commands/take-claim.ts:167-172`, `commands/release-claim.ts:24-33` and `crew/settle-ended.ts:52-82` can make separate decisions. In D check the current closing revision and outstanding requests at reservation and acknowledgement. Extend the reclaim case in `tests/give-back.test.ts:152-164` so an old reader cannot free a newer save.

### 12. Preserve the requested start and host

**High · verified · consensus · end-user council, integration, principal, prior art.** `core/background-env.ts:1-7` drops session identity. `commands/launch.ts:41-73` picks the host from it, `launch/open-chat.ts:15-29` retains identity only in memory and `launch/open-terminal.ts:14-21` can report uncertainty. Record readiness only in delivery. Let launch or crew persist and reconcile the authorized attempt using the pattern in `crew/actions/launch.ts:59-85`. No request means no start. Unknown means inspect the original attempt.

### 13. Make the ordinary close path local and truthful

**High · verified · consensus · end-user and DX council, principal, integration.** `dispatch.ts:95,132` can refresh on close and `commands/finish.ts:57-58` refreshes a cold hub. `close/verdict.ts:19-26` has no named request state. Use sufficient durable local evidence for pending delivery through the normal command and verdict. Preserve a blocked verdict when evidence is missing. Surface later holds in ordinary views and separate publication, readiness and actual launch.

### 14. Respect release order without another build dependency

**Medium · verified · consensus · principal, integration.** This spec's original `pr-opening.md:5` let C ship ahead of a slow B. Ship A and B independently in either order before C. C can prepare after A. Keep the four existing groups and gate.

## Rejected or unverified

No unverified finding drove a correction. The historical 139-second handoff has no original Git reply. Its duration cannot be assigned to one cause. A clean publication does not establish launch readiness. We rejected a whole-branch fallback for named main saves and a same-process nested synchronous race fixture. Neither protects the intended behavior. No broader testing gate, release wait phase or general scheduler is warranted.
