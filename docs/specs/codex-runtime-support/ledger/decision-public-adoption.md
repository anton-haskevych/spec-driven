---
kind: decision
applies-to: [general]
created: 2026-12-12T14:26:05-08:00
---

# Deliver the shared workflow through the public plugin

Anton wants the complete port available through the normal public plugin channel. The isolated candidate is a way to exercise the intended artifact. Continue integrating into one codebase. Preserve the existing Claude workflow and keep live Claude calls off until separately authorized.

- Keep selection, approvals, scheduling, publication and completion in shared policy. Translate host capabilities through [narrow runtime boundaries](../technical.md#adapter-acceptance-rule). Ask what adding another host would require. Avoid speculative providers and duplicate scheduling logic.
- Evaluate ordinary use at each handoff. Record what the current run actually used, the installed gap, its owner and the next release action. Track local integration, installed Codex behavior, cross-host compatibility and public delivery separately.
- Use the [release decision](../pr-opening.md#public-delivery) for each coherent capability. Preserve public release requirements for every changed boundary. A missing host check keeps the affected scope open. Preserve existing authority limits.

The [INT6 review](../research/phase-3c/2026-12-12-public-delivery-review.md) identifies the outstanding integrations. The [ranked queue](../progress.md#assignment-priority) still determines execution order.
