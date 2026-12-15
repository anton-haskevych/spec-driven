---
kind: gotcha
applies-to: [phase 3ga, phase 3g, phase 3h, phase 6]
created: 2026-12-13T15:34:00-08:00
---

# A complete daemon scan can miss independent execution roots

The [2.92.0 Desktop check](../research/phase-6/2026-12-14-release-2.92.0.md) found an active controller that the shared daemon reported as unloaded. A path can match many sessions. Verify the calling process and its exact thread before accepting the controller. That evidence covers only the caller. Keep a missing overseer's work reserved and verify each worker independently.

In 2.92.0, `runtime/codex/desktop-caller.ts` checks the parent and at most one intervening shell. A shell function piped to a formatter failed the project check during spec validation. The same doctor command called directly from the same checkout passed. Include both invocation shapes in future discovery checks. Keep this limitation out of user-facing setup.

A standalone Codex execution root can keep working while another daemon has no loaded row for it. Count the assignment from the installer's reconciled machine evidence. Keep its exact root, original turn, target and checkout through disconnection. A matching loaded session counts once. A helper, reviewer or overseer costs no execution slot. Unknown participation holds admission.

Keep outside launches frozen for a bounded migration. Recheck the installation evidence under the machine lock at the reservation write. Losing the census or its participant bindings cannot make room for another worker. Restore the predecessor only after verified drain. See [installed capacity](../research/phase-3ga/2026-12-13-installed-results.md).
