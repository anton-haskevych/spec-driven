# Rank: spec-driven crew / overseer issues by impact, and their root fixes

## Who we are
`spec-driven` is a Claude Code plugin (Bun + TypeScript, repo `/Users/antonhaskevych/IdeaProjects/claude-plugins/spec-driven`).
A solo founder (ADHD, never runs scripts by hand) builds his SaaS with it. Each spec (a feature plan split into
phases) can get an **overseer**: an interactive Claude Code session in an iTerm tab running `/spec oversee-crew <spec>`.
It launches background `claude --bg` **workers**, one per phase, in worktrees, closes them out, and ships PRs.
Typically 4-6 overseers run at once, each on its own spec, sometimes in different repos.

## How it works today
- Machine limit: 6 execute workers in total across all crews and repos (`skills/spec/tools/crew/machine.ts`, counted
  from `claude agents --json --all`).
- Loop (`skills/spec/oversee-crew.md` §3): the model starts `crew wait <ids>` in background Bash
  (`tools/commands/crew/wait.ts`: polls `claude agents` every 20 s, exits on a roster change, gone id, or 30-min
  heartbeat). Its exit re-invokes the model, which runs `crew tick` (`tools/commands/crew/tick.ts`: close out finished
  workers, relaunch "next same phase", refill free slots, print lines to act on), then must start the next wait.
- Run state per crew: `<git-common-dir>/spec-board/crew/run-<spec>.md` (frontmatter: overseer session id, state, caps;
  `## Launched` ids). Pause/resume: `oversee-crew.md` §6.
- Workers end with a handoff report and a `Crew:` line (`skills/spec/handoff.md` ~line 200) that carries counts only
  (`needs you N · say if wrong N · PR group ready … · next …`), also put in their `[handoff]` commit body.
- Claude Code facts: Stop hooks fire after every reply and can force the model to continue (`decision: block`, capped at
  8 in a row); `asyncRewake` hooks run in the background and wake an idle session when they exit 2 (timeout applies;
  not yet verified on Stop); a hook can rename a session (`sessionTitle`); iTerm tab color is an escape code written to
  the tab's tty.

## Real incidents (Dec 9-10)
- An overseer with 0 workers on a full machine (6/6) had no ids to wait on and improvised by waiting on other specs'
  workers. Another finished overseer reported the same gap independently.
- Twice, another session ran `pkill -f cat`, killing iTerm and every overseer tab. Workers (background) survived; run
  files survived on disk; overseers had to be restarted. A kill guard now blocks that command.
- A finished overseer reported: it could not open a new PR group that ships straight to main mid-run (ship-alone groups
  are fixed at `crew start`), and the worker's "say if wrong" calls were counted but their text was nowhere to be found.

## The issues (verified in code or incidents)
1. **Waiting depends on the model remembering.** Nothing guarantees the overseer starts the next `crew wait`; if it
   forgets, the crew stops silently.
2. **`crew wait` needs worker ids.** A crew with 0 workers (machine full) has nothing to wait on.
3. **Slot starvation.** When a worker finishes, its own overseer usually refills the slot first; a 0-worker crew can wait
   for hours. Crews in other repos are invisible to each other.
4. **Launch race.** Two overseers can both see 5/6 busy and both launch (7/6); a just-launched worker isn't "working" in
   `claude agents` yet.
5. **A worker stuck on a permission prompt holds its slot** indefinitely (counted busy while blocked).
6. **A stalled overseer is invisible.** If its wait dies, nobody notices; the user finds out by checking tabs.
7. **Resume bypasses the tick.** Resuming a paused crew launches its phases by hand with `crew launch`, refused on a full
   machine and outside any fairness.
8. **"Next same phase" relaunch bypasses the machine limit** and any fairness (a special case in `fillSlots`).
9. **"Say if wrong" calls are lost.** Workers report N calls; only the count is persisted.
10. **No mid-run ship-alone PR group.** A fix that must reach main fast can't get its own PR to main once the run started.
11. **Overseer tabs look like every other tab.** The user wants them yellow and titled `oversee*<spec>` (iTerm already
    tints busy tabs yellow).
12. **Waiting vs stuck look the same** to the user: no visible overseer state ("6/6 busy, 2nd in line" vs "stuck").
13. **Overseers die with the terminal.** Killing iTerm kills every overseer; recovery is manual.
14. **Polling cost.** N waits each spawn `claude agents` every 20 s.
15. **Thundering herd.** One freed slot wakes every waiting overseer; all but one spend a model turn for nothing.

## Candidate root fixes (vote yes/no)
- T1 `crew wait` keyed on the run, not ids: watches the crew's workers plus a free machine slot.
- T2 The harness owns the wait: an `asyncRewake` hook runs it and wakes the session; the model never starts it.
- T3 A Stop-hook guard: blocks an overseer from going idle without a live wait (fallback to T2).
- T4 One machine-wide slot queue (`~/.claude/…`): leased tickets renewed by the live wait, expire in ~60 s; fewest
  running workers first, then oldest ticket.
- T5 Admission under one lock plus a short "just launched" ledger, so two crews can't fill the same slot.
- T6 One launch path: fresh picks, relaunches and resumes all go through the tick and the queue.
- T7 A worker blocked on a prompt for 30+ min is stopped (conversation kept) and its phase re-queued.
- T8 Overseer heartbeat visible to other overseers; they nudge a stalled one and tell the user.
- T9 Workers write their `Say if wrong:` lines into the `[handoff]` commit body; the tick prints them.
- T10 A mid-run command to add a new ship-alone PR group, refused if its phases need another lane's work.
- T11 Session renamed `oversee*<spec>` by a hook; tab color painted by `crew start`, reset on finish.
- T12 Only the crew at the head of the queue is woken by a free slot.
- T13 Read `~/.claude/sessions/*.json` instead of spawning `claude agents` each poll.
- T14 Overseers run as background sessions (`claude --bg`, survive the terminal); a tab is only a view (`claude attach`).
- T15 A visible overseer state line in the tab title / status (waiting · in line N · running k/6 · stuck).
