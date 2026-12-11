---
kind: gotcha
applies-to: [phase 4c, phase 4d, phase 6]
created: 2026-12-11
---

# Unchanged commands can require hook review again

On Codex 0.177.1 the installed content hash changed across a plugin update even though the two existing hook declaration hashes stayed identical. The installed candidate also went from trusted to modified after replacement. The [host implementation](https://github.com/openai/codex/blob/rust-v0.177.1/codex-rs/hooks/src/engine/plugin_fingerprint.rs) fingerprints the bundle. A stable entry command alone does not prevent review.

Keep recall and validation available through the verified entry. The agent can run them without user action when hooks are unavailable. Never infer trust from a version, hook registration or previous review. Separate the hooks and all their dependencies from the main package only under a future packaging decision.
