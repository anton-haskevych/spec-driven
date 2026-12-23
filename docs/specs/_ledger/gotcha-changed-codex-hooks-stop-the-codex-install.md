---
kind: gotcha
paths: [codex-hooks/hooks.json, .codex-plugin/plugin.json, .claude-plugin/plugin.json]
seen-in: [fast-spec-operations]
created: 2026-12-22T17:41:40-08:00
---

# A release that changes codex-hooks/hooks.json does not reach Codex until the trust helper accepts it

On Anton's Mac Codex gets releases through `~/.codex/claude-bridge/plugin-hook-trust/agent.ts --publish <version>`. It refuses when `codex-hooks/hooks.json` differs from the installed copy, or when the commit at the tip of `main` is unsigned. Changing what the helper trusts needs Anton's word. Raise it before the merge, and never upgrade Codex directly around it.

**Where it is pinned.** `policy.ts` holds the expected hooks in `definitions`: event, matcher and timeout, and their count. `publish.ts` also compares the two hook files byte for byte.

**Unsigned tips.** A squash merge through GitHub is signed. A docs or board commit made by `publish-docs` or `join` is not, and it often lands last. Codex took 2.97.32 at `fa88992d`, a board commit, so the helper logs "Unsigned or unexpected commit" and never approves it.

**Seen on December 22, 2026.** 2.97.33 dropped `PreToolUse` and gave `PostToolUse` the matcher `^apply_patch$`. Claude updated, Codex stayed on 2.97.32. The attempt itself stopped even earlier, in the helper's housekeeping (`retained.maintain()`): "Unavailable or invalid input (Error)". That error is older than the release and its cause is not known. The log is `~/Library/Logs/codex-plugin-hook-trust/events.jsonl`. Don't pipe the command through `tail`, it hides the exit code.
