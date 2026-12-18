# Fast, reliable parallel crews

## Who & what
Anton and his teammates want Claude Code and Codex to run several specs at once and let a fresh overseer continue an existing crew after an interruption or update.

## Why
Saving Website Posts left Lead Alerts phase 14 with a reserved slot and no worker. A new Competition Directory overseer could see the previous chat was idle but could not take over. Both incidents needed manual intervention.

## What we'll build
- Let independent workers start together. A plan edit and an unrelated launch must each be able to finish while the other is still in progress.
- Keep the shared six-worker limit. If a launch fails before starting, free its slot automatically. If a worker might have started, find out before sending the work again. Keep other work moving.
- Let a fresh overseer take over from an idle one. Collect decisions, progress, remaining work, blockers and approval limits from the previous conversation and saved work. Show any gaps. Keep the history even if the old chat cannot respond.
- Respect an active overseer by default. Honor an explicit forced takeover in ordinary language. Only the successor may direct the crew afterward. Preserve workers, assignments, branches, edits and completed work.
- Make one short request work on either host. After installation, teammates should get compatible updates automatically without copying paths, versions or commands. Keep ongoing work recoverable across upgrades.
- Make status, planning, startup and handoff faster by avoiding repeated checks, unnecessary network calls and repeated instructions. Measure the difference on real projects.
- Give agents immediate, specific feedback when they repeat a known costly pattern. Point to the existing solution. Catch repeatable mistakes before changes ship without slowing down unrelated work.

## The real change
People direct the work. The plugin handles scheduling, recovery and routine coordination without asking people to repair its records.

## Where it touches
Both hosts, individual and whole-board crews, the shared board, team updates and the checks contributors see while editing the plugin.

## Out of scope
No new permission to merge, deploy, spend or publish customer data. Keep existing review decisions and the full Claude Code workflow. No new manual recovery procedure.
