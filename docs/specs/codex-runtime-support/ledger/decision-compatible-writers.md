---
kind: decision
applies-to: [phase 2d, phase 2e, phase 2f, phase 3b, phase 3c, phase 6]
created: 2026-12-11T20:50:25-08:00
---

# Require compatible writers and a one-time restart

Anton approved limiting mixed operation to compatible versions of Claude Code and Codex with compatible plugin installations. Before first use, finish older spec work and restart older spec sessions once. Let old background and detached work finish. Outdated clients, including a resumed session that loads obsolete code, are unsupported. Compatible releases may coexist.

This supersedes the requirement to prove that no historical executable can ever return. The [older cleanup trial](../research/phase-2d/2026-12-11-native-reentry.md) removed a merged fixture. It did not demonstrate unpublished work lost to an older client. The [cutover review](../research/phase-2d/2026-12-11-cutover-review.md) remains evidence of the limits of plugin enforcement.

Current writers must verify the running package and session, preserve unknown ownership, and stop on observed incompatibility. Test the actual installed pair competing for one phase, a displaced holder, a late resume and rollback. Never infer safe rollback from a restart. Keep the compatible version while qualified state or uncertain jobs remain.

This decision does not authorize installation changes or production activation. Keep shared Codex writes disabled pending the [group N checks](../pr-opening.md). Shared execution still depends on 2e and 2f.
