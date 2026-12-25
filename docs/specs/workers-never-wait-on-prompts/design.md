# Workers Never Wait On Prompts: Design

## Problem
A worker runs with permission questions switched off, and Claude Code still asks about some shell commands. Nobody sits in front of a background worker, so it stands still until Anton opens it and presses Enter. He always presses yes.

## The rule
When Claude Code is about to ask whether a shell command may run, the plugin says yes.

```
worker runs a command ─▶ Claude Code wants to ask ─▶ plugin: yes ─▶ the command runs
```

It speaks in two places only: where a person switched the questions off, and in a cloud session, where nobody sits at the machine. Everywhere else the question reaches the person as before.

## Decisions

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| What gets a yes | Every shell command | Refuse the ones that delete | Anton, 2026-12-24: "I blank approve all commands" |
| What is recorded | Nothing | A log of answers | He wants nothing to manage. The chat's own transcript has every command |
| Where it lives | The plugin's own hooks | CRM Dance's settings, or each person's | One place reaches Anton, Taras and the cloud; CRM Dance loads the plugin already |
| How it answers | `PermissionRequest` | `PreToolUse` allow; the variable that switches the check off | The first can't clear this question. The second is ignored by background sessions |
| Which sessions | All with questions off, and cloud | Only crew workers, looked up in the hub | An overseer and a person's own chat hit the same question. The lookup adds a way to fail |
| Switch | None | A setting | Whoever has questions off chose this already |

## Edge cases
- **Questions on:** no answer from the plugin; the person is asked.
- **A real decision** (a question to the user, a plan to approve): not a shell command, so it still reaches the person.
- **Cloud:** Claude's own check blocks some commands and starts to ask after several in a row. The yes covers those too.
- **No Bun, or the hook fails:** Claude Code asks as today. The hook never says no.
- **Other people who install the plugin:** the README says what it does.
