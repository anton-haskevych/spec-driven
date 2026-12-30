---
kind: gotcha
applies-to: [phase 3, 4, 5]
created: 2026-12-30T00:45:27-08:00
---

# An agent run proves a guide only when it can't find the answers

The fictional project is `skills/spec/tools/tests/fixtures/public-catalog/`. Its README says who may see what.

- Copy `git archive HEAD` to a folder outside the repo and delete `docs/`, `skills/spec/tools/tests/`, `AGENTS.md` and `CLAUDE.md`. Copy `node_modules`, because a link to it leads back here.
- **Claude:** `env -i HOME USER PATH TMPDIR SPEC_HUB=<run>/hub.sqlite claude -p --setting-sources project --strict-mcp-config --plugin-dir <copy>` with `/spec-driven:spec …`. The next turn uses `--resume <session_id>`.
- **Codex:** `codex exec --ignore-user-config -s workspace-write` drops `SPEC_HUB` for the commands it starts, and then its sandbox refuses the real `~/.spec-driven`. Pass `-c 'shell_environment_policy.set.SPEC_HUB="…"'` and the run's folder in `sandbox_workspace_write.writable_roots`.
- Put a failing `osascript` and `tmux` first on `PATH`, so no run opens a tab.
- **Simulating a session that stopped halfway:** start a new Git history. With the old one the agent finds the finished plan in the last commit.
- **Run the old guides too.** They kept most facts of this conversation in the spec as a whole. What the new ones added was in the phases themselves and in the stub after an interruption.
