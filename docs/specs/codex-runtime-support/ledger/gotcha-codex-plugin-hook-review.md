---
kind: gotcha
applies-to: [phase 4c, phase 4d, phase 6]
created: 2026-12-11
---

# Unchanged commands can require hook review again

## Verify the installed revision separately

The [2.92.0 release](../research/phase-6/2026-12-14-release-2.92.0.md) reached main and the marketplace checkout through a signed direct commit. The local Codex updater also checked for a matching merged PR and successful main CI. A direct commit cannot supply the PR evidence. Check the actual installation and hook selection before reporting adoption. This constraint belongs to the local updater.

## Bundle changes

On Codex 0.177.1 the installed content hash changed across a plugin update even though the two existing hook declaration hashes stayed identical. The installed candidate also went from trusted to modified after replacement. The [host implementation](https://github.com/openai/codex/blob/rust-v0.177.1/codex-rs/hooks/src/engine/plugin_fingerprint.rs) fingerprints the bundle. A stable entry command alone does not prevent review.

Keep recall and validation available through the verified entry. The agent can run them without user action when hooks are unavailable. Never infer trust from a version, hook registration or previous review. Separate the hooks and all their dependencies from the main package only under a future packaging decision.

## Isolate installed checks from other sessions

During 2b and 4c testing, five loaded sessions retained a temporary plugin's hook paths after native uninstall. Later tool calls could encounter missing files. Removing the test package and restoring settings alone did not refresh those loaded sessions. Do not install an experimental plugin into the shared Codex home, overwrite another session's configuration or archive unrelated sessions.

The [2.72.0 release check](../research/phase-2b/2026-12-11-release-2.72.0.md) separated native registration from live execution. A disposable installer home verified the package and its hooks. The configured daemon used the explicit installed path in disposable projects. For hook delivery only, one test checkout registered the exact resolved hook commands in its own project layer. Verify that only the intended handlers await review. Record this distinction accurately. Close only proven test roots before cleanup, then verify no loaded session points at the disposable paths. Keep explicit checks available when review is pending.
