---
date: 2026-12-24
wave: 1
lens: implementation
slug: one-hook
brief: product-brief.md
---

# Recon Wave 1 — one-hook

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Done in the prep session itself, without agents: the change is one hook. Claude Code 2.1.358, plugin 2.108.1.

## Verified
- **What asks.** In `bypassPermissions` Claude Code still asks about a Bash command when it can't rule out a dangerous `rm`. The prompt of 2026-12-24 was a read-only loop with zsh's `${(f)f}`, run by a subagent of a crew worker. Every overseer message that named the request named a shell command.
- **A `PermissionRequest` hook clears it.** Tried with real `claude --bg --permission-mode bypassPermissions` sessions: in the main session, in a subagent, and for a command with `rm` in it (the file was deleted). The payload has `tool_name`, `tool_input` and `permission_mode`. The answer is `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}`.
- **`PreToolUse` "allow" does not clear it** (docs, permission-modes).
- **Running sessions** reload hooks from settings files (docs, not tried). Whether a plugin update reaches them is not known.
- **Cloud sessions have no bypass mode**, only Accept edits, Plan and Auto (docs, permission-modes). `cloud-host.ts:22` starts cloud workers with `--permission-mode auto`. Auto asks after its classifier blocked 3 actions in a row or 20 in total; a yes resumes it. So a hook that looks for bypass mode only does nothing there.
- **A cloud session is known by `CLAUDE_CODE_REMOTE=true`**; `skills/spec/cloud-worker.md:11` relies on it already.
- **Delivery.** CRM's `.claude/settings.json:227` enables the plugin for everyone in the repo, and `ops/src/cloud-setup` installs it on a cloud machine, where it is there from the first session. CRM needs no change.
- **Wiring.** `hooks/hooks.json` holds the plugin's Claude hooks. Codex reads `codex-hooks/hooks.json`, which must not change (`_ledger/gotcha-changed-codex-hooks-stop-the-codex-install.md`).

## Reuse
- The launch line of `hooks/hooks.json` (`command -v bun … || true`) and the script folder `skills/spec/tools/hooks/`.
- `skills/spec/tools/tests/plugin-hooks-wiring.test.ts` pins the hooks and runs their commands with and without Bun.
- The working personal hook: `~/.claude/hooks/permission-request/bash/answer-prompt.ts`.

## Blast radius
- The repo is public. Everybody who installs the plugin and works in bypass mode gets the yes as well, so the README has to say it.
- In the cloud the yes also covers what Auto's classifier just blocked.
- `safe-to-close` also edits `hooks/hooks.json`. `cloud-workers` edits `oversee-crew.md`, which needs no change here: its line about stuck sessions stays for other questions.

## Still open
- One real cloud session has to show that the plugin's hook answers there. Only possible after the release.

## Neighbors
- `cloud-workers`: related · `safe-to-close`: related, same file · `dead-workers-never-block`, `oversee-crew-spec`: related, nothing to change there
