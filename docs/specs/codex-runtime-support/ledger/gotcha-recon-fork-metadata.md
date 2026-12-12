---
kind: gotcha
applies-to: [phase 2a, phase 2c, phase 4d]
created: 2026-12-11T13:27:17-08:00
---

# Native recon can inherit history

On 0.177.1 three observed recon children had both parentThreadId and forkedFromId equal to the initiating ID. Each also had threadSource subagent and a matching source.subAgent.thread_spawn.parent_thread_id. Rejecting every copied history would disable real recon. A fork alone proves no delegation. Check the native spawn relationship before following the observed, source-qualified parent chain. Do not infer authority from names or shared session history.

An outgoing root can unload before its idle children. The combined 4d and 2c tests caught this when general ancestry checks began requiring every parent to be present. At local handoff, record the observed idle child IDs under the outgoing source and root. The successor may ignore an idle child with a matching native edge and receipt even after the root unloads. A new child with the same absent parent, an active child or a different source still blocks pickup. This exception applies only to the isolated transition.
