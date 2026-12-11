---
needs: [2b]
pr: M
---

# Phase 2c — Recognize sessions across both hosts

**Goal:** Use the same session identity in all shared observations.

**Outcome:** See who is working, where and whether the information is current. A disconnected source leaves its work protected.

**Files to touch:**

- `tools/runtime/{identity,resolve-identity,read-sessions,sessions}.ts`, `tools/sessions/{session-doc,facts,list}.ts`, `tools/board/{session-docs,attribution,joins}.ts`, `tools/context/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Reuse SessionRef and sameSession. The record already encodes source and ID, but sessionFactsOf still derives a Claude reference and several joins compare raw IDs. Preserve separate machine and holder information across remotes. A session document reports activity and never confers a claim.

## Deliverables

- [ ] Inject verified session identity into session facts, context, board attribution and self-exclusion. Bind legacy identities only to a known Claude source and preserve parked continuations and native descendant relationships.
- [ ] Determine participating sources from configuration and persisted evidence. Keep healthy observations on partial failure. Distinguish verified absence, unavailable and unknown. Claude-only users need no Codex service.
- [ ] Test equal IDs across hosts and same-host sources, canonical paths, missing parents, ambiguous homes, partial pagination and remote sessions. Confirm no new authority to modify shared data.
