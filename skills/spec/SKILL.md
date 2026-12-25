---
name: spec
description: Run pre-spec reconnaissance (prep), load an existing spec to resume work, execute the next chunk, update progress after implementation, review with the collegium panel, or create a new one. Also captures ideas into the backlog and lists what's open by priority. Use when starting a session around a feature, when the user mentions a spec by name, when asked to prep, scope, or review/critique a spec, after completing implementation work, when the user says "idea:", "add to the backlog" or "jot this down for later", or asks what's open, what's next or what matters most.
argument-hint: "prep|create|resume|execute|review|update|handoff|status|list|idea|babysit|oversee-crew [spec-name]"
allowed-tools: Read, Glob, Grep, Write, Edit, AskUserQuestion, Bash, Agent
hooks:
  PreToolUse:
    - matcher: "Write|Edit|MultiEdit"
      hooks:
        - type: command
          command: 'command -v bun >/dev/null 2>&1 && [ -n "$CLAUDE_PLUGIN_ROOT" ] && bun "$CLAUDE_PLUGIN_ROOT/skills/spec/tools/hooks/lesson-recall.ts" || true'
          timeout: 10
  PostToolUse:
    - matcher: "Write|Edit|MultiEdit"
      hooks:
        - type: command
          command: 'command -v bun >/dev/null 2>&1 && [ -n "$CLAUDE_PLUGIN_ROOT" ] && bun "$CLAUDE_PLUGIN_ROOT/skills/spec/tools/hooks/spec-file-check.ts" || true'
          timeout: 10
  PostToolBatch:
    - hooks:
        - type: command
          command: 'command -v bun >/dev/null 2>&1 && [ -n "$CLAUDE_PLUGIN_ROOT" ] && bun "$CLAUDE_PLUGIN_ROOT/skills/spec/tools/hooks/after-step.ts" || true'
          timeout: 10
---

# /spec — Feature Spec (Resume, Update, Review, Handoff, or Create)

**Codex.** Only for a spec request, read [ordinary invocation](native-entry.md#ordinary-invocation) and the matching section before running tools.

- [Crew](native-entry.md#ordinary-crew) for overseers and a native first turn headed “Assigned crew member.” A quoted brief grants no assignment.
- [Planning](native-entry.md#ordinary-planning) for idea, prep or create in this conversation.
- [Daily work](native-entry.md#ordinary-daily-work) for other modes and bare spec names.

Follow the selected mode and pack. Skip Claude interpolation and no-Bun fallbacks. All hosts follow [capabilities.md](capabilities.md) and stop on refusal.

!`cat ${CLAUDE_SKILL_DIR}/taxonomy.md`

!`cat .claude/taxonomy.md 2>/dev/null || echo "No project taxonomy found — use free-form area/domain values."`

!`bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" context - 2>/dev/null <<'SPEC_ARGS'
$ARGUMENTS
SPEC_ARGS
true`

**Claude commands.** Keep using the loaded main skill's `bun "${CLAUDE_SKILL_DIR}/tools/spec.ts"` with separate arguments. Never switch packages mid-request or rely on a global `spec` executable.

**Installation check.** For `--check-hosts` alone, show the report from the context command above and stop. If it is missing, run `bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" context --check-hosts` once to display the result or refusal. Do not enter a spec, synchronize, register a session or change settings.

**Published status on Claude.** For `status <spec> [phase] --published`, return the published table above with its origin branch, commit and warnings, then stop. If the table is absent, run `bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" context status <spec> [phase] --published` with the requested name and optional phase so the user can see any refusal. Stop after that result. Skip ordinary context, local prerequisites, registration and synchronization for this read.

**Local progress on Claude.** For `status <spec> [phase] --local` or `list … --local`, show the result above with its warnings and stop. Report any refusal, missing result or `Status unavailable` line as unavailable. Never fetch, reconstruct a frozen plan from files or retry live. A status refusal also ends an ordinary live request.

**Writer protection.** If the initial context or any later command reports `writer protection:`, stop before edits, launches, claim changes or cleanup. Report the refusal. When it says that this session runs an older plugin, ask the user to restart the session and then load `/spec` again: a resumed chat goes on with the old plugin until it does. Preserve the checkout and claims. Do not fall back to manual steps or another dispatcher.

**If `$ARGUMENTS` names no spec:** the conversation comes first. A spec this conversation already resumed or executed is the spec, even when a pack above names another; re-run `spec.ts context <mode> <name>` for it. Otherwise use the `<spec-pack>` above when there is one; its `spec=` is the resolved spec. `inferred="true"` means the tool picked it from this tree: a claim taken here (with its phase), else the one spec the branch's changed files belong to. Say which spec you are working on in one line and carry on. If instead a line says the changed files belong to several specs, ask which one. If it says nothing in this tree points at a spec, `execute` takes the board's top ready row, runs it and says so (execute.md §0.2); other modes infer the feature name from the conversation, propose a kebab-case slug and ask the user to confirm before proceeding.

## Sub-command parse

Before treating `$ARGUMENTS` as a feature name, check for an explicit sub-command token. With Bun, `spec.ts context` applies these same rules and a pack's `spec=` wins; apply them by hand when there is no pack.

**Sub-command set:** `prep`, `create`, `resume`, `execute`, `review`, `update`, `handoff`, `status`, `list`, `idea`, `babysit`, `oversee-crew`.

**Matching rule** (case-insensitive, whitespace-tokenized):

1. Split `$ARGUMENTS` on whitespace and strip trailing `.,;:!?` from each token.
2. If the **first** token is in the sub-command set: `sub_command = first`, `rest = the remaining tokens`.
3. Else if the **last** token is in the sub-command set: `sub_command = last`, `rest = all-but-last tokens`.
4. Else: no sub-command — fall through to `## Routing` below.

`feature` is the first token of `rest`; any tokens after it are a **chunk hint** passed through to the mode (`/spec execute my-feature phase 3a` and `/spec my-feature phase 3a execute` → feature `my-feature`, hint `phase 3a`).

**Chunk reference in the feature slot.** If that first token is a whole chunk reference — `next`, `continue` (the phase somebody left), a phase id (`3`, `7ab`, `9.10`), `phase<id>` or `phase-<id>`, or `phase` followed by another token — and no spec has that name, the whole of `rest` is the hint and `feature` is empty (`/spec execute phase15` → hint `phase15`). A spec that really exists by that name (`2fa`, `next`) stays the feature; `phase2-rollout` is a name, not a reference.

If `feature` is empty after extraction, resolve it as in the no-spec rule above. **Exceptions:** for `list`, `rest` is an optional filter; do not infer from context. For `idea`, everything after the token is the idea's text, not a feature name. `oversee-crew` takes an optional spec, only when named: never infer one.

**Dispatch:**

| Token | Action |
|-------|--------|
| `prep` | Read [prep.md](prep.md) and follow it. Pre-spec reconnaissance: align on the real change, scaffold the folder + `product-brief.md`, then fan out recon waves into `research/`. Hands off to `create`. |
| `create` | If `docs/specs/<feature>/` already exists **as a full spec** (has `progress.md`), refuse with: `Spec '<feature>' already exists at docs/specs/<feature>/. Use /spec <feature> to resume, or remove the folder first.` If it exists in **prep stage** (only `product-brief.md`/`research/`, no `progress.md`), proceed — read [create.md](create.md); it consumes the prep output. Otherwise (fresh) read [create.md](create.md) and follow it. |
| `resume` | Read [resume.md](resume.md) and follow it. |
| `execute` | Read [execute.md](execute.md) and follow it, starting at its *Entry* section (direct entry) — it runs *Preconditions*, picks the chunk (honouring any chunk hint), loads Stage B context itself, then runs the work loop (principles → recon → preflight → council → decompose → TDD). Skips Stage A's halt: typing `execute` **is** the confirmation. |
| `review` | Read [review.md](review.md) and follow it. |
| `update` | Read [update.md](update.md) and follow it. |
| `handoff` | Read [handoff.md](handoff.md) and follow it. |
| `status` | Read [status.md](status.md) and follow it. |
| `list` | Read [list.md](list.md) and follow it. The feature name is optional — when omitted, list open specs and the backlog; when present, treat it as a filter. |
| `idea` | Read [idea.md](idea.md) and follow it. Captures an idea (a card with the board on, else a file in `docs/specs/_backlog/`), or closes or drops one. |
| `babysit` | Read [babysit.md](babysit.md) and follow it. `rest` is `<spec> <group> [hold]`: carries that PR group's PR to merged, or with `hold` to green and held for review. Launched by execute's PR gate (`launch babysit`); the user doesn't type it. |
| `oversee-crew` | Read [oversee-crew.md](oversee-crew.md) and follow it. Turns this session into an overseer that keeps background workers busy and writes no code: on the board's ready work, or with `<spec>` on that spec alone (several such overseers can run at once, one per spec). |

`resume`, `execute`, `review`, `update`, `handoff`, `status`, and `babysit` each start by running *Preconditions* (below). `prep`, `create`, `list`, `idea` and `oversee-crew` carry their own checks.

After dispatching, **stop**. Do not also evaluate the routing section below.

## Session lifecycle

One session works one spec, and usually one chunk:

1. A fresh session starts with `/spec resume <name>` or `/spec execute <name>`. That invocation ties the session to the spec: by the name it gives or, when it gives none, by the conversation, then by this tree's claim or the one spec its changed files belong to (the pack says `inferred="true"`). Never by the branch name.
2. Work runs until the stopping rule in `execute.md` fires.
3. `/spec handoff` closes the session. The next chunk starts in a new session.

**A session that handed off may stay open** as the user's own tab: it answers questions, reads the board and launches the next phase, even into its own tree (an idle session with no claim doesn't hold it). Before it writes in a tree again (commit, merge main, push, edit a file), it runs `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim list`. If another live session holds a claim on that tree, it doesn't write: it tells the user which session holds it and offers to ask that session through `SendMessage`.

**The overseer** (`/spec oversee-crew [<spec>]`, [oversee-crew.md](oversee-crew.md)) is the one long-lived session (one for the board, plus one per overseen spec): it writes no code, launches background workers and babysitters, and keeps its state outside the conversation (the hub, claims, workers' hand-off notes). It never hands off. When its chat gets long, after a summary, or when the user wants a fresh chat, it rotates by itself: `crew rotate` starts the next overseer, which takes the crew over, and its workers keep running.

**Prep and create are one session.** The session that preps a spec writes it too (prep.md → *Lock and hand off*), however large its context: never launch, offer or suggest that spec's `create` in another session. Split them only when the user asks for it in so many words, and even then ask once first: *"Do you want me to really do the create separately from this session's context?"*

**A spec the user asks for is prepped and written here.** "Make / create / prep a spec for X" is a request to this session, not a spin-off. Only a spec this session finds on its own while working another one is spun off (prep.md → *Spin-off*): it writes the `seed.md`, links the dependency and launches a fresh session, which preps and writes that spec itself; this session stays on its spec.

Compaction is not part of the flow. If the conversation does get compacted, treat it as a stop signal and hand off at the next clean boundary. An overseer rotates then, and a hook tells it so.

**Context budget (hook).** Registered by this skill's frontmatter, it reads the session's context size from its transcript after every step. At 500K tokens it says once, in a line starting `spec-driven context:`, to finish the unit and hand off; from 700K it says so again at the first step and every 8th after. That line is a stop signal (execute.md §8). An overseer gets another one, at 650K tokens or 32K before the end of a smaller window, that tells it to rotate (oversee-crew.md §6). A chat that moved its crew gets none. A session already handing off carries on, and a prep or create session writes the spec here: context size is never a reason to move create to another session. Subagents never see it. A resumed session (`--resume`, or `claude attach` on one that ended) has no frontmatter hooks until `/spec` runs again in it. An overseer hears it there with its next prompt.

Worktrees change nothing here. Execute §1 puts the session in its spec PR group's tree (*Tools* → Trees), so a spec with several PR groups has several trees. Every path in this skill is relative to the session's working directory.

## Tools

`${CLAUDE_SKILL_DIR}/tools/` holds Bun scripts that the modes and hooks call. The user never runs them. They need Bun; when `bun` is missing, or in environments that don't run skill hooks, skip the tool step and do the same check by reading the files.

- **Spec-file check (hook).** Registered by this skill's frontmatter (hook commands address scripts through `$CLAUDE_PLUGIN_ROOT`; `${CLAUDE_SKILL_DIR}` is empty inside hooks), so it exists only in sessions where `/spec` was invoked. After every Write or Edit to a spec's `CLAUDE.md` or a ledger entry, it validates the frontmatter. If the check fails, the result comes back as blocking feedback: fix the file before continuing.
- **Unsaved spec docs.** The plugin records spec documents edited with Write, Edit, MultiEdit and NotebookEdit. The Claude Stop hook defers during active background shell, review and workflow tasks. Otherwise it warns once per checkout until the recorded paths are clean and published. A failed check still counts as unresolved. Shell edits may be unrecorded. At handoff check all your work, commit it and let `finish` send it. A reminder grants no permission to commit or publish.
- **Context pack (at load).** For `resume`, `status`, `execute`, or a bare spec name, the skill runs `spec.ts context` as it loads. A `<spec-pack spec="…" mode="…">` block then appears near the top of this file, holding what that mode would otherwise read and filter by hand: the status table rendered to `status.md`'s rules, the next chunk, raw in-flight notes, and for execute the picked phase entry, the phase-scoped ledger rows, the code-map rows, `CLAUDE.md` and a doctor summary. When the block is present, use it and skip the reads it says it covers. With no spec named, `resume`, `status` and `execute` get the pack of the spec this tree's claim names, else of the one spec the branch's changed files belong to (`inferred="true"`), or a line naming the candidates or saying nothing points at one. When it is absent (no Bun, a cloud or Codex session, a prep or legacy spec), read the files as the mode describes. The same pack is available mid-session: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts context execute <name> [phase]`.
- **News (hook).** A session that follows a spec is told what others did to it, in lines that start with `spec-driven news:`. It hears after a step, with the next prompt, and when it is reopened. It follows the spec it loaded with `resume` or `execute`, claimed, registered for or directs. It hears that its phase has another plan, that work it waits for is finished, on main or deployed, that somebody took its phase, that a question was answered, and that the spec was paused. Of other phases it only hears which ones changed. Each fact comes once and only when the remote has it. They are facts, not orders: re-read the phase before building on the old plan. Between its steps a reopened session hears them again once `/spec` ran in it.
- **Lesson recall (hook) and `lessons` commands.** See *Project ledger*. The hook adds matching codebase lessons before code edits. `lessons similar|add|recall` back the project-ledger write path.
- **Playbook.** `docs/specs/_playbook/` holds project-wide reusable pieces. `gates.md` has one `## <name>` section of `- [ ]` checks per build target, and `pr-opening.md` references them as `gate: <name>` (`spec.ts gates <spec>` expands the ones a spec's `pr-opening.md` references; `spec.ts gates --name <gate…>` expands named sections directly). An optional `archetypes.md` extends the plugin's phase shapes ([archetypes.md](archetypes.md)). An optional `settings.md` holds the project's loop rules in frontmatter: where spec docs live (`docs: main | branch`), PRs draft or ready, merge method, the default ship mode for specs without `ship:` (`pr.ship`), whether specs may join the board's shared record (`board.record: on | off`, read from the default branch), what shows that a machine in Claude's cloud can build the project (`cloud.ready`: a file of the project, without which `crew launch … --cloud` is refused), external checks, infra signatures (`checks.infra-signatures`: plain text, not `*` patterns, that the project's own tests print when a service they need is down; a failed job whose log holds one anywhere reads `infra: yes` even beside a real test failure, and `pr rerun` re-runs it up to the attempt cap), the crew's standing go (`crew:` workers, babysitters, and the gate kinds a worker passes itself, `self-approve`), and the `gates.md` sections to run on each commit (`gates.per-commit`), after merging main and in a fresh worktree. Packs show them as a `Settings:` line; `spec.ts settings` prints them for modes without a pack. Without settings, a fresh project with origin uses the board and docs on main. A project with file plans or no origin keeps docs on its branch. PRs default to draft.
- **Tag playbooks.** Any other `docs/specs/_playbook/<name>.md` whose frontmatter has `match:` is the project's rules for one kind of work, e.g. `match: { domain: [growth] }`. A spec gets it when every field in `match:` hits one of the values in its `CLAUDE.md` (any taxonomy field: `domain`, `area`, `scope`, tags); a phase can also name one with `playbook: <name>`. The resume and execute packs inject matching playbooks automatically; prep, create and review run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts playbooks <name>`. Treat a playbook as house rules for that spec, ranked above the plugin's defaults. Keep each under 60 lines and point to a skill for depth; the doctor checks `match:` values against `.claude/taxonomy.md`.
- **Spec-file writers.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase tick|deployed|add|split|move|set|task|park|unpark|note …` edit checkboxes, the deployed marker, the phase list (`add --task` gives a new phase its deliverables), where an item lives (`move <spec> <item…> --to <phase> --from <phase>`), a phase's plan fields (`set <spec> <phase> --needs | --needs-merged | --needs-deployed | --same-files-as | --pr | --gate | --title | --outcome`, `none` clears), an existing phase's tasks (`task <spec> <phase> --add "<text>"… | --edit <task> "<text>" | --drop <task>`; a done task is never edited or dropped) a phase's park question (`park` writes it under `## Needs you` in the phase's in-flight file, `unpark` records the answer) and its hand-off note (`note <spec> <phase> --file <note.md> | --clear`: the in-flight file, keeping its `## Needs you`); `lessons add` records a project lesson (*Project ledger → Write path*). Each validates its whole change before writing and refuses with a reason (ambiguous item, task phase without evidence, unticked phase). On a spec that has joined the board (*Join*), `phase tick <spec> <phase> <task-id>` names the task by its id as the pack shows it (`2.3`), saves the tick with this folder's commit and answers at once. The commit is pushed by itself, without pre-push hooks, and the tick follows it. While a release holds the branch both wait, and the commit is safe on origin. A tick whose commit left the branch or was turned down is given back, and the next pack says so: tick again on the new commit. A task someone else closed refuses with who and when. A task phase's item and a `Gate:` item take `--evidence` and push nothing; on the board a `Gate:` item's approval is its answered `gate` question, which `--evidence` records in the same write and which a tick without `--evidence` takes as its evidence. `park` asks a question document on the record (`q<n>`, one open per phase; about the `Gate:` task when that is next), `unpark` answers it, and `note` writes the phase document's hand-off note, which every tree's pack reads instead of its in-flight file. Every other action also writes a joined spec's record in one batch, planned again against the newest record: a plan change (`add`, `split`, `move`, `set`, `task`) raises the spec's plan version and is refused when it would break an edge or close a `needs` cycle there; `move` names tasks by id and ids stay with them; `park` keeps the question on the phase's record; each is saved here and sent by itself. Run `spec.ts phase` for the flags. Every change to a spec's plan or progress goes through them (*Plan changes*); a hand edit is only for sessions without Bun, on a spec still in files.
- **Remote.** The `pr` group carries a PR from open to merged. Only agents run it: each command's last stdout line is its result, and [babysit.md](babysit.md) says which run in background Bash. `<target>` is a PR number, `<spec> [<group>]` (found by the group's branch), or nothing (this branch's PR). `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts pr status [<target>]` prints a `verdict:` line, then every check by state (running with elapsed time, queued, cancelled, failed with its log tail, saved log, infra and fails-on-main facts, passed and skipped folded, external checks from settings apart as not blocking). `pr open <spec> [<group>] [--draft]` opens the group's PR with its phases' Outcome lines, or marks a draft ready once CI has registered. `pr wait [<target>]` blocks until the verdict settles (at most 25 min) and exits once. `pr rerun` re-runs infrastructure failures only, within GitHub's attempt cap. `pr merge [--now] [--method m]` merges pinned to the green head and lands the merge line on main (a joined spec: on its PR document instead). `pr log [--add | --start | --pushed | --stopped]` prints or writes the per-PR babysit timeline. `pr hold [<target>] --how-to-review <file>` adds the `hold-for-review` label (creating it if missing) and writes the file as the PR body's *How to review* section, replacing an earlier one. Execute's PR gate asks the one PR question (§10). `spec.ts push` pushes the current branch to its own name on origin (refuses a detached HEAD, and code on the default branch). Every push of a branch, `finish` included, refuses a commit that holds what looks like a key and names it: take it out of the commit. `push --cleared <commit>` sends that commit, only on a person's own word that it may leave, never on yours. `spec.ts publish-docs <spec>`, in `docs: main` projects, pushes the branch, then lands its committed spec docs on the default branch through git's 3-way merge (refuses, pushing nothing to main, when main changed the same lines) and merges that snapshot back. Both print one `Remote:` line; handoff and review run them. Both refuse a lane of a spec in spec-branch mode: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts merge-back <spec>` merges `origin/feat/<spec>` and the default branch into the lane and prints the gates to run, then `merge-back <spec> --push` lease-pushes the lane onto `feat/<spec>` (`feat/<spec> moved` → run `merge-back` again) and, with `docs: main`, publishes the spec docs (execute.md §1, handoff.md §3). On the default branch both first sync with origin, printing a `Synced:` line when main moved. The default branch follows origin by itself in the main checkout, while a session waits there and when one registers (*Sessions*): a fast-forward, or, over spec-doc commits of its own, a merge built like publish-docs' (origin's tip first parent, never a rebase). A local edit in the way, a conflict with origin, code commits on main or an unreachable origin leave the checkout untouched with a `main folder:` line. `spec.ts resolve-docs [<spec>] [--push]` lands a spec-docs conflict with main that publish-docs or the main folder refused, from a throwaway tree at origin's tip, never by merging main into the branch (*Send to origin*).
- **Launch.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch <sub-command> <spec-name> [<phase>]` opens a fresh Claude Code session running `/spec-driven:spec <sub-command> <spec-name> [<phase>]` in a new iTerm tab, tmux window, Terminal.app window or kitty split in your tab (a new kitty window when kitty's remote control is off), picked from the environment; inside Orca (`ORCA_CLI_COMMAND` set) it opens as an Orca agent in the tree's workspace instead, a chat or a terminal by the user's Chat | CLI choice. The new tab opens without taking focus, so the user stays in the tab they were in; in Orca the chat comes to the front (`--focus`), because Orca leaves a chat launched in the background out of its sidebar until it is opened from session history. A phase goes only with `execute`: launch first runs `trees place` and opens the session in that tree (its `Tree:` lines come first), and a busy tree launches nothing. `launch babysit <spec> <group>` opens in that PR group's existing tree the same way, and refuses `no tree for <branch>` rather than cut one. Without a phase the session opens in the current checkout. One line back: `Launched: <terminal> — <name> <sub> [<phase>]` (iTerm adds the tab: `Launched: iTerm tab 6 (⌘6) — …`; pass it on so the user knows where to look), or `launch: run this in a new terminal: <line>` when it can't (no supported terminal, automation refused); then give the user that line. A Codex session gets a Codex chat instead: `Launched: Codex — <name> <sub> [<phase>] · codex://threads/<id>`. Prep's *Spin-off* and *Next sessions* use it. `launch babysit <spec> <group> hold` tells the babysitter to hold the PR for review ([babysit.md](babysit.md)).
- **Crew.** Only the overseer runs these, from the main checkout, and [oversee-crew.md](oversee-crew.md) says how. Crews, their workers, the computer's six slots and the line for them live in the hub (`~/.spec-driven/hub.sqlite`). `crew overseer` is the briefing for whoever runs a crew next: who directs it, what the user said that still counts, what nobody noted yet, its workers and its questions. `crew note --file <note.json>` saves what the user said, and `crew instructions [<spec> [<phase or group>]]` prints what counts. A worker runs that one too, for its own work. `crew start` starts one or takes it over, for the whole board or with `--spec <spec>` for one spec, whose work then gathers on `feat/<spec>`. `crew tick` closes the workers that ended, frees their slots, starts what is ready and prints what needs the overseer. `crew wait` (background Bash) ends when there is something to do. `crew launch execute|babysit …` starts one named worker, with `--cloud` in Claude's cloud, only when the user asks for that, `crew message` writes to one, `crew check <id>` says how one stands, and `crew give-up execute|babysit …` ends one that nobody can read and stops one in the cloud, only on the user's word. `crew rotate` (background Bash) moves the crew to a fresh chat, which takes it over. `crew pause | resume | handoff`, `crew ask | answer`, `crew direct`, `crew release` and `crew continue` do the rest. The crew of the whole board leaves a spec alone that has a crew of its own.
- **List.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list` prints the board, FOCUS lane first when any spec has `focus:` (`list --local` skips the fetch); `list [table] [all] [filter] [--json] [--local]` prints open specs and backlog ideas by priority ([list.md](list.md)). `--json` is the table's data for other agents and skills.
- **Board.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board [focus|flight|ready|blocked|you] [--who <name|me>] [--for <name|me> [--keep <spec>]] [--json] [--local]` builds the board from `origin/<default>` (its documents are kept in the hub, so every checkout sees the same thing): open phases across every spec in lanes (a spec with phases that nobody has reviewed or started is one `review` row instead), ready ranked by focus position, then overdue, priority, due, unblocks, recency. FOCUS (only when a spec has `focus:`) gives each focus spec one row: progress, what is happening now, and who is on it, per person: this repo's sessions on this machine (by claim, then the session's own document, then launch title, then a non-main tree touching only that focus spec), other machines' sessions (from their documents, with the phase their claim holds) and claims, and the open PRs its `pr-opening.md` links, by author; `other sessions` lists the rest. `board focus` prints it alone (`none` when empty); `--who <name|me>` keeps the rows that person owns or works on, in `--json` too; bare `board --who <name|me>` also opens with that person's section (the specs they own with each one's state, their live claims on any machine, their open PRs, and for me this machine's sessions), carried in `--json` as `people`. `--for <name|me>` is what is offered to that person: it keeps the ready rows whose spec they own or nobody owns, plus `--keep <spec>`'s rows, and leaves the other lanes and FOCUS whole; it is what suggestions read. `--for me` with no git user.name keeps every row, sets `who: { unknown: true }` and prints `Can't tell who you are (no git user.name): showing everyone's work, owners marked.` Owned ready rows carry `(owner)`, a malformed owner `(owner?)`. Every worktree's unmerged spec docs overlay it: ticked or half-done phases go in flight, a phase needing one ticked only in a worktree is ready there, ★ marks ready rows sharing no files with work in flight. Base alone decides done. A lane prints alone, uncapped. `--json` is the versioned model for agents (`{ board }` or `{ board: null, error }`); `--local` skips the fetch. A tool command, not a `/spec` sub-command.
- **Finish.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts finish <spec> [--also <path>]…` ends a session's work on a spec ([handoff.md](handoff.md) → *Finish*). It sets the status, sends only what nobody sends by itself, looks again, and then notes that the phase goes back and the session ends. It asks origin nothing and waits for nothing: a background process sends what is saved here, then releases the claim and ends the session on the board, in that order and also when origin is back only later. It prints an `Open:` line for everything still open and the close sentence last, and a crew's worker gets no sentence. One that died is simply run again. `close-check <spec>` is its reading half, with the same checks and sentence, for a session that goes on: it changes nothing. A tool command, not a `/spec` sub-command.
- **Page.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts page [<card-id>] [--json]` is the board for people to look at: one server per clone on 127.0.0.1, started detached from the main checkout with a state file (pid, port, plugin version) in the git common dir, on a port derived from the clone so a link survives a restart; a second run reuses it, replaces one an older plugin started, and opens the browser (`page: <url> (started | already running | restarted on <version>)`). *Now* shows what needs the viewer (the count is in the tab title), the sessions that wrote today (red: quiet with work no remote has) and the moving cards with a square per covering phase; *Plan* a row per tag, P0 first, folded into a panel per covering spec, *Open* and *Done*; `/#c<id>` opens one card with its origin quote, phases and waiting question. The server builds the HTML; it reads the remote every 5 s, rebuilds when something changed, after 60 s or after an answer, and sends every open page a tick each cycle, so a page with no tick for 15 s greys out under a banner. Its one write is answering a waiting question with the version the page showed (`answerPlan`), accepted only as JSON from its own address; nothing else is editable there. It exits after 2 h with no page open. `--json` prints the model the page shows (one card with an id). Offered by [list.md](list.md) on the user's word; a background crew session is refused. A tool command, not a `/spec` sub-command.
- **Focus.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts focus add <spec> <must|should|could> | move <spec> <must|should|could> | drop <spec>` keeps the team's focus set as `focus: <band>` in each spec's `CLAUDE.md` (MoSCoW: must, should, could; no line = not in focus). The board orders specs inside a band by overdue, due, priority, name; there is no rank. It reads the set at a freshly fetched `origin/<default>`, commits the one changed `CLAUDE.md` onto that tip and pushes it, retrying once if main moved; the checkout is never touched, and any `docs:` setting works. A spec only on a branch is refused (`land the spec first`), and a refused push writes nothing (`focus: push to <default> refused: …`). It changes main for the whole team, so it only runs on the user's word ([list.md](list.md) → *Focus*). A tool command, not a `/spec` sub-command.
- **Ship.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts ship <spec> <auto|hold-for-review>` writes the spec's standing ship mode as `ship:` in its `CLAUDE.md` on `origin/<default>`, the way `focus` writes its band (`ship: <spec> is <mode> (<sha>)`). The PR moment reads it, else the project's `pr.ship`, instead of asking: `auto` babysits to merge, `hold-for-review` babysits to green and holds ([babysit.md](babysit.md)). A spec only on a branch is refused. It changes main, so it only runs on the user's word. A tool command, not a `/spec` sub-command.
- **Owner.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts owner <spec> <name|me|none>` writes `owner:` in the spec's `CLAUDE.md` on `origin/<default>`, the way `ship` writes its mode (`owner: <spec> is <name> (<sha>)`, `owner: <spec> has no owner (<sha>)` for `none`). `me` is the configured git name (`git config user.name`); without one, or with a name of under 3 letters to match on, it refuses. A spec only on a branch is refused. It runs only on the user's word that the spec is someone's (or nobody's), never on its own and never for the spec's creator. A tool command, not a `/spec` sub-command.
- **Spec status.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts spec-status <spec> <status>` sets the spec's `status:` (taxonomy → *status*; a project taxonomy's values when it lists them) the way `owner` writes its name (`spec-status: <spec> is <status> (<sha>)`). Named `spec-status` because `/spec status` is a mode. A tool command, not a `/spec` sub-command.
- **Spec fields on the board.** For a spec that has joined the board (*Join*), `status`, `owner`, `focus` and `ship` live on its record, not in `CLAUDE.md`: `spec-status`, `owner`, `focus` and `ship` write the record and put no commit on main (saved here first, like a tick), and every reader takes them from there. A spec joined before 2.54.0 is upgraded by the first command that writes it: its four fields and its PR numbers are copied from its files in one batch. Relations, `stale` and `dropped` stay in `CLAUDE.md`. Each PR group of a joined spec has a PR document (branch, number, head, state: not opened, draft, open, green, merged, closed) in place of its `PR #n · branch` and merge lines: `pr open` and `pr merge` write it, and `pr status` and every session that reads the remote write what GitHub says (matched by branch, then number), so a PR opened or merged on github.com moves it too. Only `pr status` sets green. The board places a joined phase by its stage (todo, doing, built, merged, deployed; `done` for a task phase): a built phase stays in flight until its PR merges, and a built PR group nobody opened is a *Needs you* row (`built, PR not opened → open it`).
- **Questions.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts question ask <spec> <phase> "<question>" [--recommend "<answer>"] | answer <spec> <q-id|phase> "<their words>" [--if-version <v>] [--as-overseer] | list [--all] [--json]` is one list of the decisions that wait on a person. `ask` and an answer by phase are `phase park` and `phase unpark`; an answer by id quotes the person with who and when, and is refused when someone answered first or the question changed since it was read. `--as-overseer` marks an overseer's own decision, which no approval takes. `crew direct` adds it unless `--their-words` says that a person said it. `list` covers every spec on the board, on every machine; specs in files show their parks on the board. `crew tick` prints the open ones for the overseer. A tool command, not a `/spec` sub-command.
- **Cards.** With the board on, work the team (`board.people`) will build, fix or run is a card on the record, never a call, message or follow-up to do or the customer's own work ([idea.md](idea.md) → *What is a card*): `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card add "<title>" --quote "<their exact words>" --app <where> [--person <name>] [--at <when>] [--commitment promised|asked|idea] [--priority p0-p3] [--due YYYY-MM-DD] [--assignee <name>] [--tag <name>]… [--cover <spec | spec#phases>]…` gives it the next number (`c97`) at the tip and writes its one origin quote in the same batch; it refuses offline, since Claude quotes the number at once. `card import <backlog-slug> [--cover …]` makes a `_backlog` file a card (once: a second import names the first card). `card load --file <docs.json> [--move-taken]` brings a whole board in with its own numbers: the file holds documents already in record shape, `{ "cards": { "c01": … }, "sources": { "c01/a": … }, "tags": { "<name>": … } }` (ids by number, so `c01` is `c1`; mapping another board's fields into it is the caller's one-off script), and they land in one batch at the tip after the same checks as `card check`, never queued. A number already on the board refuses the whole load; `--move-taken` moves each such card, with its sources and covers, to the next free number above the file's and the board's, and prints `c1 → c105`. `card update <id> …` (`none` removes a field), `card source <id> --quote … --app … [--role mention|evidence]` (a quote is never edited; a correction is a new source), `card cover <id> <ref>… [--remove <ref>]…` (the link lives on the card; a spec's pack lists its covering cards with their quotes), `card close <id> "<evidence>"`, `card drop <id> "<why>"` (a card is never deleted), `card tag <id> <tag>… | card tag <tag> [--kind …] [--priority …]`, `card list [--all] [--tag <name>] [--json]` (grouped by tag) and `card check`. An assignee must match one of `board.people` in settings. Never put contact details in a card or quote: the reader refuses an email or a phone number. Every spec has a card: prep adds it, join and `plan apply` make one from `CLAUDE.md` when none covers the spec, and a spec joined before 2.56.0 gets one on its next touch. The board proposes closing a card once every phase covering it merged, and flags a done card whose phase is still open. A tool command, not a `/spec` sub-command.
- **Claims.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim take <spec> <phase> [--continue | --take-over] | release <spec> [<phase>] | list` says who works on a phase. A claim is taken on origin first, as the ref `refs/spec-claims/<spec>/<phase>`, and then kept in the hub, which every clone on this computer shares. Execute §1 takes the claim, and `finish` releases it. Take refuses a phase that is not in the spec, one in progress in another worktree, or one held by a live session (`claim refused: …`). It takes over a claim whose session closed, whose worktree is gone, or whose phase is done. When session liveness can't be read, nothing is taken over. A phase somebody holds on another machine is refused too (`claimed by <user>@<host> …`). When origin doesn't answer, `Nothing was taken` or `Don't know yet` says so, and an attempt that arrives late is finished or undone by itself. Release first lets this session's board changes leave, then deletes the ref. If they can't leave, the claim stays and says why. A take in a tree also pushes its branch (never the default branch), so the phase's work exists on origin from the start. `--continue` is the user's "continue": it takes the claim of another computer whose holder showed no life for an hour (a tick, a note, a commit, the end of a turn), and refuses otherwise. `--take-over` is the escape hatch: it takes any claim, local or remote, live or not, and only runs on the user's word ("take it over"). Whoever loses a phase is told, can't tick it or push from its folder any more, and keeps everything in that folder. The packs skip phases another live session on this machine or anyone on another machine holds, and say who worked on them last, when and how far (`### Picked up from`). The board shows claims in flight, other machines' claims as `remote <age>`, and lists them under needs you after `REMOTE_CLAIM_STALE_DAYS`. A tool command, not a `/spec` sub-command.
- **Unsaved work.** When a turn ends, what is only in a claimed phase's folder leaves by itself: commits go to their remote branch, unless the PR is in review or merged, a release holds the branch or a commit has a key or a Git LFS file in it, and edits are copied to `refs/spec-saved/<spec>/<phase>/<folder>`. Keys, unsaved files that aren't plain text (pictures too), files over 20 MB and ignored files stay out and are named. The folder, its index and its branch are never touched. The packs show what others left and when. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts edits restore <spec> <phase>` puts it into the folder of whoever has the phase, as edits, and into a folder of its own when anything is in the way. Run it again after an interruption and it goes on. `edits discard <spec> <phase>` is for work that nobody wants. Only the computer that made a copy deletes it, once each of its files is committed there, somebody discarded it or the phase is done. A folder that was deleted and made again is offered its old copy. A tool command, not a `/spec` sub-command.
- **Trees.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts trees place <spec> <phase> [--json]` gives the session its worktree: one per spec PR group, on branch `feat/<spec>-pr-<group>` (`feat/<spec>` when the phase has no `pr:`). In spec-branch mode a lane's tree is cut from `origin/feat/<spec>`, a ship-alone group's from the default branch, and group `default` is the final PR on `feat/<spec>` itself. It finds the tree by branch, then by the workspace scan, and refuses one another session is working in: a live claim on it, a session mid-task there, or an idle one that left uncommitted changes. A session left open after its handoff, idle in a clean tree, doesn't hold it. An existing tree is fast-forwarded to its published branch when it is clean and nobody works or starts there, and says so when it stays behind. Otherwise it reuses a local branch, takes over `origin/<branch>`, or cuts a new tree from a freshly fetched `origin/<default>`: never local HEAD, never the WorktreeCreate hook. A new tree gets the gitignored files `.worktreeinclude` lists (`.env`, `.env.local` without one) and names the `gates.bootstrap` gate to work through. Trees go under one root per person and clone: `worktrees.root` in `<git-common-dir>/spec-driven/local.md`, never committed, detected on first use from where that person's trees already are (`~/claude-worktrees/<repo>` when there are none). When the user asks to keep trees elsewhere, rewrite that key. `trees prune` lists trees under that root whose branch is merged (an ancestor of origin after holding work of its own, a commit made on it or a push under its own name, or a merged PR's head), fully pushed, and with no session open in it, idle ones included; a worktree another tool made elsewhere (an Orca chat's, a Codex task's) and a fresh branch that never held work are never listed; `--apply` removes them and their branches. A folder goes only when nothing in it would be lost: edits, untracked and ignored files keep it (`.env.local`, a database, notes, logs, a nested repository), except packages, caches and build output, and files that are the same in the main checkout. A program that runs in it keeps it too, and so does anything that can't be read; folders beside the trees that git doesn't list as worktrees are named, never removed. `finish` starts `trees prune --auto --spec <name>` for its spec. A crew's tick and whoever opens a spec start it for every spec, at most once an hour, which also takes a session's own folder after it is gone. Both keep every group with unfinished work and leave occupied trees alone, also one that was just given to somebody. A folder that stays for what is in it is named once, under the pack of the next session a person opens or in the overseer's tick (`The finished folder … stays: …`), and `trees prune` lists all of them with the reason. Tell the user. Delete one only on their word for exactly that folder: look through it again, name what goes, then `git worktree remove --force <path>`. Execute §1 places before it claims, and the board targets ready rows at their tree and shows `prune N merged trees`. A tool command, not a `/spec` sub-command.
- **Record.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts record status` looks after the board's shared record, the ref `refs/spec-board/record` on origin (not a branch: no PR, clone or build sees it). A joined spec's plan and progress live on it. Every change is saved on this computer at once, shown to every session here, and sent by itself within seconds, also after the terminal closed. Its line ends `· saved here, not sent yet`, which needs no follow-up. `status` says what isn't sent yet and why, and what was not kept: a change that no longer fits when it is sent, for example because someone else closed the task first, is dropped, and its session reads why in its next pack or plan change. Plan it again then, if it is still wanted. `record export <spec> [--unjoin]` is the way back: it writes `progress.md`, the task boxes with their done marks and evidence, and the edge frontmatter into this tree from the record (refusing when a phase file is missing here); `--unjoin` then takes the spec off the record in one batch. Commit and publish the files after it. Use it for one spec that misbehaves on the board, and for every joined spec if the board is turned off. A tool command, not a `/spec` sub-command.
- **Join.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts join <spec>` puts a spec's phases and tasks on the record in one write, when the default branch's `settings.md` says `board.record: on` and `docs: main` (it refuses otherwise, and offline: a join is never queued). It reads the spec at a freshly fetched `origin/<default>` and in every worktree of this clone that changed it, matches tasks across copies by their text, counts a task done in any copy as done (evidence: the tick's ` — ` note, else that tree's head commit), writes every phase's edges out, and prints one `join:` line per disagreement it left alone (a tree task matching no task or two, a phase only in a tree whose file isn't on the default branch). Then it lands `> On the board since <date>. This list is frozen; the board is the source.` under the title of `progress.md` on the default branch. A second run says `already on the board` and lands a missing banner. `join <spec> --from-tree` adds this tree's ticks that the record has open, matched by text (evidence: the box's note, else this tree's head): how ticks made on another machine before the join reach the record; the pack says `Tree is ahead of the board` when it is needed. `join <spec> --tidy` takes the frozen lines out of a joined spec's files in one commit on the default branch: `progress.md` becomes the stub (title, banner, the manual read line), and the phase files lose their task boxes (one sentence pointing at the board takes their place) and their edge frontmatter (`needs`, `needs-merged`, `needs-deployed`, `same-files-as`, `pr`; `gate`, `code`, `due` stay). It skips each file a worktree of this clone or a fetched `origin/feat/<spec>*` branch still changes, and names the tree or branch holding it; `finish` runs it. `plan apply <spec> --file <draft.json>` writes a new spec's plan straight onto the record in one batch (create.md → *Write*): phases with explicit `needs`, tasks as texts (ids `<phase>.<n>` are given), PR groups and gates, checked like the doctor checks a plan; it refuses a spec that already has `progress.md`, the board off and offline, and on success writes the stub `progress.md` itself. A tool command, not a `/spec` sub-command.
- **Sessions.** On a board with the record on, each session has one document on it (`sessions/<slug>.json`, named by the whole session key): who, machine, tree, branch, mode, the spec it works on, the plan version it saw, when it last wrote and what its tree holds that no remote has (`ahead` commits, `edited` paths). Every write a session makes stamps it as one more change in the same commit (last write wins; the board's own `pr` syncs don't), so its time is a heartbeat and two sessions, or two sub-agents of one, never conflict over it. What a session holds is not in it: that stays its claim, and the board joins the two by session id. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts session register <prep|create|review|execute|babysit|overseer> <spec> [--title "<text>"]` brings the default branch here up to origin first, then sets the mode and spec, and `session end` removes the document (`finish` does it, so a finished session's last stamp never reads as work not on the remote); prep, create and review run it at entry because they take no claim (an execute session is placed on the one spec its writes touch). A spec's pack lists the other sessions that wrote to it in the last day as `Session: <mode> by <person> on <host> (tree <tree>), last wrote <age> ago`. The board turns a tree whose latest document says it holds commits or edits no remote has, after three quiet hours, into a *Needs you* row (this machine's trees are counted afresh at board load; another machine's as last written); documents older than a week are ignored. Apart from session documents, a local default branch holding commits origin's lacks for over 30 minutes is the first *Needs you* row (`main has 4 commits not on origin`): read from the branch itself, so no later session in that checkout hides it. It is never queued: `The board is off here` or an unreachable origin means nothing was written, so carry on. A tool command, not a `/spec` sub-command.
- **Doctor.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts doctor <name>` checks one spec for drift: frontmatter against the taxonomy, ledger entries against `ledger/INDEX.md`, phase boxes in `progress.md` against their phase entries, and stale in-flight notes (`in-flight/*.md` and a legacy `in-flight.md`). For a joined spec it checks the record instead of `progress.md`: a phase document that doesn't read (error), a phase file missing in this tree, and boxes left in a phase file after the tidy (warnings). Handoff runs it before committing. Fix every `error` line; fix `warning` lines that this session caused.
- **Check edited files together.** During ordinary prep and create, collect the files written for each named spec. Before saving an edit set, run one `doctor <name> --file CLAUDE.md --file phases/phase-1.md` with one spec-relative selector per changed file, including research. Use the normal host entry even when hooks are silent. Check every result, correct errors and rerun the set in a fresh command. For a move use the destination. After a move or deletion check references and run the full named doctor. Keep existing full checks and restricted workflows.

## Send to origin

Every mode that ends with work in the tree sends it this way; mode files point here by name.

1. **Commit this spec's folder only:** `git add docs/specs/<name>/` and `git commit -- docs/specs/<name>/` (plus any backlog file the mode wrote). Other specs' files, code and journals (`docs/journals/`) in the tree are not this mode's to send.
2. **Send:** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts publish-docs <name>` with `docs: main`, `spec.ts push` with `docs: branch`, and in a lane `spec.ts merge-back <name> --push` (handoff.md §3). In the main checkout both sync with origin first (`Synced: …`). Keep the lines for the report.
   **Interrupted author save.** If the reply is missing or publication is unconfirmed, use the same command in the same checkout and session to check the recorded attempt. Keep the original spec, resolution tree and ownership. The command verifies the original commit before continuing any remaining step. Report newer edits separately from earlier acceptance. If the result stays uncertain, stop and preserve the attempt. Never repeat plan application, create a new resolution, or push by hand to recover a missing reply. A failed local merge or catch-up still needs reconciliation even when main accepted the docs.
3. **A refusal that names a command** (`… — run spec.ts resolve-docs`, or a lane's `run spec.ts merge-back <name>`): run it, in this session. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts resolve-docs <name>` prints the conflicted files by their path in its own tree, with the round: edit them there, never in this checkout (keep both sides' changes; for a single value, take the newer), commit with the `git -C <tree> commit` it prints, then `spec.ts resolve-docs <name> --push`. `Resolved: docs on main (…)` ends it. A lost lease comes back as the next round; at most 3 rounds, then it says to stop: report `Blocked:` with its files.
4. **A refusal that names no command** (origin unreachable, a push origin turned down, code on the default branch): print it as is and report it as `Blocked:`. Never retry blind, force, `--no-verify` or work around it.
5. **Then the verdict:** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <name>` reads what this spec and this branch still hold that isn't on its way to main, and prints the close sentence the report ends with (*Reports*).

Without Bun, run `git push -u origin "HEAD:refs/heads/$(git branch --show-current)"` and say the docs were not published; the next publish covers everything since the last snapshot.

## Plan changes

### Revise existing work together

For an agreed reorganization, use the agent's ordinary update workflow. During discussion only read or preview. Preserve every approval requirement. Leave individual phase commands for a single independent change. Never recreate an existing plan with `plan apply`.

1. Read `plan show <spec> [--phase <id>] [--json]`. Request task wording only for affected phases. Look at incoming waits, claims, conflicting ticks and open questions. Use `planVersion` from this view.
2. Put the agreed changes in one JSON file outside the package. Use `plan revise <spec> --file <changes.json>`. For each other plan the user authorized, append `--also <name>`. Keep single-spec reviews within their own spec.
3. Save the exact JSON output to a separate preview file. Check its summary, resolved tasks, source and destination, required guidance and approvals. Explain the impact in plain words. Stop for a material unresolved choice. A pending local change needs reconciliation before apply.
4. When authorized, use `plan revise <spec> --file <preview.json> [--also <name> …] --apply`. Use the normal protected entry on each host. Keep that file until publication is confirmed. A competing edit requires a fresh view and a new preview. A lost response or pending checkout uses the same preview and scope for reconciliation. Never recreate the transfer to recover. Read the affected plans again and report outstanding approvals.

```json
{
  "planVersion": 21,
  "changes": [
    { "moveRemainingTasks": { "fromPhase": "2b", "toPhase": "4a" } },
    { "retirePhase": { "phase": "2b", "replacedBy": "4a", "reason": "Calendar now owns publication" } }
  ],
  "preferredOrder": [{ "phases": ["1a"] }, { "phases": ["2a", "4a"] }]
}
```

An earlier group wins among eligible phases. A group can tie several items. Omit the order to keep it, or pass an empty list to clear it. Do not invent dependencies for priority.

Each change has one operation. Use `fromSpec` for another authorized plan, `toSpec` for transfers and `spec#phase` for a successor in another plan. The source and destination of `moveTasks` take the same fields as `moveRemainingTasks` plus a list of `tasks` by exact ID. Other operations are `addPhase` (title, tasks, optional after and edges), `setPhase` (phase and fields), `splitPhase` (id, titles and matching items lists of open positions starting at 1) and `changeTask` (phase, action and texts for add, or task, ifText and replacement text for edit, or task and ifText for drop). Include the reviewed wording for corrections.

File plans retain identity and retirement history in `revision.json`. Keep it with the plan. A revision with file changes prepares a scoped commit on the current published branch and sends the documents and board together. Use the project's publication checkout. A refusal leaves the original scope in place. Never copy a pending plan into frozen files.

A spec's plan and progress change only through `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts phase …` (*Tools* → Spec-file writers). Each command finds where the spec lives, its files or the board's record once it has joined (*Tools* → Join), and writes there. Mode files never ask which: they run the command.

| Change | Command |
|---|---|
| Tick a task | `phase tick <spec> <phase> "<prefix>"\|#N\|<task-id> [--evidence …]` |
| A phase is deployed | `phase deployed <spec> <phase> [--date YYYY-MM-DD]` |
| A new phase | `phase add <spec> "<title>" [--after <id>] [--needs …] [--pr X] [--code false] [--task "<text>"]…` |
| A phase with two jobs | `phase split <spec> <id> "<title>"… [--items "b:1,2"]` |
| Tasks to another phase | `phase move <spec> <task>… --to <phase> [--from <phase>]` |
| Edges, PR group, gate, title, Outcome | `phase set <spec> <phase> [--needs …] [--needs-merged …] [--needs-deployed …] [--same-files-as …] [--pr X] [--gate …] [--title …] [--outcome …]` |
| Add, reword or drop a task | `phase task <spec> <phase> --add "<text>"… \| --edit <task> "<text>" \| --drop <task>` |
| Park, answer | `phase park` / `phase unpark` (or `question answer <spec> <q-id>`) |
| Hand-off note | `phase note <spec> <phase> --file <note.md> \| --clear` |

- **Join first.** Execute, review, update and handoff run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts join <spec>` before their first plan change. When the default branch's settings say `board.record: on`, it puts the spec on the board; pass its `join:` line on in one line. `already on the board` and `The board is off here` mean there is nothing to do. Any other refusal (origin unreachable) leaves the spec in files for this session; say so in one line.
- **Read it the same way.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts context status <spec>` (the phase table) and `context execute <spec> <phase>` (one phase with its tasks, ids and evidence) read either home. A joined spec's files hold no boxes, so never read its progress from them.
- **Name a task as the pack shows it**: by its id (`2.3`) on the board, by its text or `#N` in files (`#N` counts open tasks only: `#1` is the first one not yet ticked).
- **Report what the command printed.** Its line is the report line (plan version, ids, what moved); don't re-derive it from files, which a joined spec no longer updates.
- **Prose stays in files.** Goal, guidance, notes, files to touch, `design.md`, `technical.md`: edit them as always. The spec's status goes through `spec.ts spec-status <spec> <status>` (both homes; on the board a hand edit of `status:` changes nothing).
- **Without Bun** (no `bun`, a cloud session) make the same change by hand in the files: the box in the phase file, the `progress.md` line, the frontmatter edge. A joined spec isn't changed by hand: its `progress.md` says it is on the board. Read it there and leave the change to a session with Bun.
- **Reading a joined spec without Bun:** `git fetch origin refs/spec-board/record`, then `git show FETCH_HEAD:specs/<spec>/spec.json` (the phases in order) and `git show FETCH_HEAD:specs/<spec>/phases/<id>.json` (one phase: edges, tasks with their ids and evidence).

## Routing

(Reached only when no sub-command token was matched above.)

Check if a spec folder exists at `docs/specs/$ARGUMENTS/`.

**Spec does not exist** → read [create.md](create.md) and follow its instructions

**Spec exists, still in prep** (no `progress.md` — only `product-brief.md`/`research/`) → read [prep.md](prep.md); it resumes reconnaissance from where it left off.

**Spec exists** (has `progress.md`; a spec on the board keeps it as a stub, *Plan changes*) → determine intent from conversation context:
- User mentions "handoff", "hand off", "wrap up", "pass to next agent", or "closing session" → read [handoff.md](handoff.md)
- User mentions "review", "critique", "evaluate", "collegium", or asks for agents to review the spec → read [review.md](review.md)
- User just finished implementation, mentions updating/checking off items, or says "update" → read [update.md](update.md)
- Otherwise (session start, wants to work on it, mentions it by name) → read [resume.md](resume.md)

## Preconditions

Every mode that works on an existing spec (`resume`, `execute`, `review`, `update`, `handoff`, `status`, `babysit`) runs this check first — one definition, referenced by name from each mode file. Resolve `docs/specs/<name>/`, then:

1. **Missing folder** → print `Spec '<name>' not found at docs/specs/<name>/.` and stop. Never offer to create — that is `create`'s job.
2. **Prep stage** (folder exists, no `progress.md` — only `seed.md` / `product-brief.md` / `research/`) → the spec body isn't written yet. Take the mode's prep-stage action from the table and stop.
3. **Legacy layout** (has `progress.md`, no `ledger/INDEX.md`) → read [legacy-layout.md](legacy-layout.md) and apply the section for this mode wherever the mode file targets files the spec doesn't have.
4. Otherwise → current layout; continue with the mode.

Check prep stage **before** legacy: a prep-stage folder also lacks `ledger/INDEX.md` and must not be misread as legacy.

| Mode | Prep-stage action |
|---|---|
| `resume`, `execute` | Read [prep.md](prep.md) instead — it resumes reconnaissance where it left off. |
| `status` | Print `Spec '<name>' is in prep — no phases yet. See product-brief.md. Run /spec prep <name> to continue recon, or /spec create <name> to write the spec.` |
| `update`, `handoff`, `review`, `babysit` | Print `Spec '<name>' is in prep — nothing to <update \| hand off \| review \| babysit> yet. Run /spec prep <name> to continue recon, or /spec create <name> to write the spec.` |

## Next-chunk rule

Deterministic. Used by `resume` (to suggest) and `execute` (to pick when no chunk hint is given). The packs and `spec.ts ready <name>` compute it; without Bun, apply it by hand.

1. **Ready set** = every open phase whose edges are satisfied (*Phase edges* below): each `needs` phase is ticked, each `needs-merged` phase is proven merged on the default branch, each `needs-deployed` phase is ticked and marked deployed, and no `same-files-as` sibling is in progress or ahead of it in `progress.md` order. A phase already in progress (some sub-items ticked) comes first. When no phase file declares edges, the ready set is just the first unchecked phase, as before.
2. **Active phase** = the first phase in the ready set that no other live session on this machine, and nobody on another machine, has claimed (*Tools* → Claims); the packs name the claimed phases they skip. The rest of the set are phases that can run in parallel, for example in another worktree and session.
3. **Next chunk** = the first contiguous run of `- [ ]` lines under the same heading in that phase's entry, capped at 5 items. If the unchecked items span sub-headings or are split by checked items, take the first contiguous run.
4. **Nothing ready but phases still open** → the spec is blocked. Say what blocks it (the waiting reasons) and stop.
5. **No unchecked phase left** → there is no chunk; the next step is the PR gate in `pr-opening.md`.

## Next sessions

Apply [workflow capabilities](capabilities.md) first. A direct execute launch or a reply to the latest Next sessions menu settles the launch choice. Preserve the exact reply, including a pasted row and any host override. Never ask the user to confirm it again or copy a check code. Report each start, refusal, deferred tree and uncertain delivery separately. For an uncertain row look at the terminal first, because the tab may be there. Never repeat a send to find out whether it worked. A launch grants no publication or ship rights.

Handoff, review and create end with this block, and so does any answer to "what's next". The user never types a `/spec` line. The PR question (execute.md §10) and these rows never share a message: when a handoff asks it, the rows wait until the answer is handled.

1. **Read the board:** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board ready --for me --keep <this session's spec> --json` (handoff runs it after *Commit*, so its fetch never races the push). Its ready lane holds only your specs, unowned ones and this session's own spec (*Priority, due dates and owners*); `who.unknown` means git has no user.name and the lane is everyone's. Don't re-derive lanes. Each ready row carries `spec`, `phase` (execute rows only), `title`, `next` (`prep`, `create`, `review` or `execute`), `target` (`{ workspace }` or `{ newWorktree }`), and `treeBusy` when another session works in its tree.
2. **Print up to 3 numbered rows** from the ready lane, then the board's `Needs you:` items, one line each, then the reply line:
   ```
   Next sessions:
   1. <spec> <phase, or the next sub-command> — <title> · <tree: workspace name, or new <folder>>
   2. …
   Needs you: <item>; <item>
   Reply with row numbers to launch.
   ```
   On `who.unknown`, print `Can't tell who you are (no git user.name): showing everyone's work, owners marked.` above the rows. The rows this session itself recommends come first: create puts its own spec's `review` row at 1, a review of spec X puts X's first ready phase at 1, and a handoff puts its own spec's next ready phase at 1. A prep session never lists its own spec's `create` row: create runs here. A spec with phases that nobody has reviewed or started comes as one `review` row; its execute rows come first only when the user says to skip the review. Mark a row whose tree is busy with its `treeBusy` text, not as startable.
3. **The reply.** Row numbers (`1`, `1 3`), `start 1 and 2`, `go` or `yes` (= row 1), or a pasted row launch those rows: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch <row.next> <spec> [<phase>]` each, with the phase only for `execute` (launch places the tree first, *Tools* → Trees). A number answers the most recent numbered list this session printed, and it launches only when that list is *Next sessions*: after the PR question, "1" means babysit. With no *Next sessions* block in view, print it again and wait; never launch straight from the board. Rows that share a tree launch once; the others wait and come back in that session's handoff. Report a refusal (busy tree, held claim) as is; don't retry it. Pass on each `Launched:` line, and a `launch: run this in a new terminal:` line unchanged.

Without Bun, skip the block.

## Reports

A report of work done (execute's end-of-chunk brief, handoff, a standalone update, review) opens with three lines, then the mode's own block:

```
Impact: test runs behave the same as this morning — nothing you'd notice yet.
On merge: nothing changes for anyone; it unlocks phase 12, the speed-up itself.
Left: phases 12–14, then PR E (the last of five PRs for faster backend tests).
```

- **Impact** starts from the first sentence of the **Outcome** line of each phase this session moved (the execute pack holds the entry), plus a number when one was measured (`14 min → 5 min`). Say "nothing you'd notice yet" when that is the truth. No file names.
- **On merge** says what merging this branch changes for whom, and what it unlocks.
- **Left** comes from `spec.ts ready <name>`: the phases still open and the PRs still to come.
- Gloss every internal label the first time a report uses it: `PR C2 (the second of three PRs for the lock work)`, `phase 12 (the speed-up)`.

A handoff prints the header once; the update flow it runs skips its own. Resume and status don't print it (no work was done; status is tool-rendered), and babysit's final report keeps its shape.

**The close sentence** ends every report of work done, right after the mode's own block and before *Next sessions* or execute.md §10's question. A handoff and a babysitter get it from `finish`. Every other mode runs, after the send (*Send to origin*), `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <name>` (`--also <path>` for each backlog file or project lesson the mode wrote) and print its last line as is, with the `Also here:` line above it when there is one; never phrase a close yourself. Each `Open:` line above it names something still open and what settles it. Do all that are yours to do (commit, send, a note, the status), run close-check again and print the new sentence. Otherwise print it as is. Crew workers report the actual handoff and omit the close sentence. Babysit's final message keeps its shape and ends with the sentence.

## Say if wrong

One rule for every mode: when to decide and when to ask.

- **Decide, then list it.** A choice with a sound answer that stays inside the work and can be undone: a mechanism where either option meets every concern, a name, where a file splits, which of two equivalent tools to use. Make it, then list it under `Say if wrong:` in the next report, all on one line: `Say if wrong: in-flight notes per phase file, not sections (git test showed sections conflict) · lessons as one-line pointers`.
- **Ask.** The answer changes what the work is (a deliverable cut or added, the phase Goal or Outcome), moves scope between specs or reorders another spec's phases, deletes or migrates data, changes an external contract, or two sound positions genuinely contradict. Give your recommendation with each. Having a recommendation never turns a fork into a default.

Always asked, whatever the recommendation: the prep brief stop, review's forks, claim take-over, opening a PR (execute.md §10's question, unless the spec's `ship:` or settings `pr.ship` answers it) and the merge method when `pr.merge` is unset, merging, deploy confirmation, create's phasing gate, task-phase items only a person can do, and preflight's and the persona council's *Forks for you*. A crew worker parks the phase on them instead of asking (`phase park`, execute.md → *Crew worker*).

# Spec layout reference (layout v1)

All sub-modes follow the rules below. This reference is embedded in SKILL.md (not injected via `!cat`) so it always loads with the skill.

## File tree

```
docs/specs/<name>/
├── CLAUDE.md                                   # metadata + routing
├── seed.md                                     # origin record when spun off from another session (prep.md → Spin-off)
├── product-brief.md                            # stable reference — business intent (≤30 lines, no code); by prep
├── design.md                                   # stable reference — problem, UX, decisions
├── technical.md                                # stable reference — contracts, architecture
├── progress.md                                 # thin index: phase list + top-level checkboxes + pointers
├── pr-opening.md                               # PR-readiness gate: spec state + pre-PR checks (not a phase)
├── code-map.md                                 # load-bearing files inventory (scaffolded empty)
├── in-flight/                                  # ephemeral pending work, one file per phase (on-demand; by handoff)
│   ├── phase-<id>.md                           #   one session's notes for its phase
│   └── pr-<group>.md                           #   a session with no phase (PR gate)
├── phases/                                     # parent folder for all per-phase content
│   ├── phase-1-<slug>.md                       #   flat file — default shape for small phases
│   ├── phase-2-<slug>.md
│   └── phase-N-<slug>/                         #   folder — complex phase with supplementary files
│       ├── plan.md                             #     main phase plan (mirrors the flat-file role)
│       └── <descriptive-name>.md               #     supplementary files added as needed
├── reviews/                                    # on-demand; dated YYYY-MM-DD-<slug>.md; immutable
├── research/                                   # on-demand; immutable
│   ├── YYYY-MM-DD-<slug>.md                    #   prep recon waves + deep research (root)
│   └── phase-<N>/                              #   per-chunk execute notes for phase N
│       ├── YYYY-MM-DD-<chunk>-recon.md
│       ├── YYYY-MM-DD-<chunk>-preflight.md
│       └── YYYY-MM-DD-<chunk>-council-plan.md
└── ledger/                                     # forward-propagating learnings
    ├── INDEX.md                                # warm cache: one row per entry with [applies-to] tag
    └── <kind>-<slug>.md                        # free-form kinds: gotcha, principle, domain, decision, workaround, …
```

## Artifact purposes

| Artifact | Kind | Purpose |
|---|---|---|
| `CLAUDE.md` | stable | Metadata frontmatter + file index + relationship to code |
| `product-brief.md` | stable | Business intent — who/what/why, the real change, out of scope. ≤30 lines, no code. Written by prep; the contract recon agents work against |
| `seed.md` | stable | Handover from the session that spun this spec off: the user's words, decisions, what the parent needs, evidence. Read by prep; then kept as the origin record |
| `design.md` | stable | Problem, decisions table, UX flows, wireframes |
| `technical.md` | stable | API contracts, data models, architecture |
| `progress.md` | small | Thin index of phases; top-level checkboxes; pointers into `phases/` |
| `pr-opening.md` | small | PR-readiness gate — spec state (<20 lines) + pre-PR checks scoped to touched subprojects. Not a phase |
| `code-map.md` | small | Load-bearing files this spec depends on or introduces |
| `in-flight/phase-<id>.md` | ephemeral | One phase's pending state; overwritten by that phase's handoff, deleted at a clean boundary |
| `phases/phase-*.md` (flat) | small-to-medium | Per-phase plan + sub-checkboxes + guidance |
| `phases/phase-*/plan.md` (folder) | small-to-medium | Same as flat, for phases with supplementary files |
| `phases/phase-*/<supplementary>.md` | on-demand | Tier sub-plans, wireframes, fixture notes, scratch |
| `reviews/*.md` | on-demand, immutable | Collegium review snapshots; never edited |
| `research/*.md` | on-demand, immutable | Deep-research and prep recon-wave snapshots; never edited |
| `research/phase-<N>/*.md` | on-demand, immutable | Per-chunk execute recon, preflight and council notes for phase N; never edited |
| `ledger/INDEX.md` | warm cache | One row per ledger entry with `[applies-to]` tag + one-line summary |
| `ledger/<kind>-*.md` | forward-propagating | Durable learnings tagged by phase scope |

## progress.md rules

- **Thin index only.** Phase list, top-level checkbox per phase, short pointer to each phase entry inside `phases/`.
- **Pointer format reflects phase shape:**
  - Flat-file phase: `phases/phase-1-canonical-schema.md`
  - Folder-shape phase: `phases/phase-8-csv-import/plan.md` (always points at `plan.md` inside the folder)
- **Sample shape:**
  ```
  ## Phases
  - [ ] Phase 1 — Canonical schema → `phases/phase-1-canonical-schema.md`
  - [x] Phase 2 — Migration runner → `phases/phase-2-migration-runner.md`
  - [ ] Phase 8 — CSV import → `phases/phase-8-csv-import/plan.md`
  ```
- **Forbidden content in progress.md:**
  - Session logs
  - Handoff brain-dump blocks
  - Gotchas / dead ends / open questions
  - Decision tables
  - Detailed sub-checkboxes
  - Implementation guidance prose
- If any of the above would otherwise be written here, redirect:
  - Durable learnings (cross-phase) → `ledger/<kind>-<slug>.md`
  - Phase-local guidance + sub-checkboxes → the phase entry inside `phases/`
  - Ephemeral mid-session state → `in-flight/phase-<id>.md`
- A phase top-level box flips to `[x]` only when all sub-checkboxes in its phase entry are checked.
- **On the board** (a joined spec), the phase list and its boxes live in the record. `progress.md` stays as a stub: the title, the `On the board since` banner and the manual read line (*Plan changes*). Routing and *Preconditions* still tell a spec from a prep folder by that file, so it never goes away. `plan apply` writes it for a new spec and `join --tidy` cuts a joined spec's list down to it.

## Per-phase entry rules

- **Every phase has its own entry from birth.** Scaffolded at create time, one per planned phase, inside `phases/`.
- **Default shape: flat file** — `phases/phase-<N>-<slug>.md`. Holds phase goal, dependencies, files to touch, implementation guidance, sub-checkboxes, and any phase-local notes that don't forward-propagate.
- **Folder shape** — `phases/phase-<N>-<slug>/` with `plan.md` inside — for phases that need supplementary files (tier breakdowns, sub-plans, ASCII diagrams, fixture notes). Can be chosen at birth when complexity is known, or promoted from flat file later.
- **Promotion path (flat → folder):** when a flat phase file outgrows its scale, offer promotion. Move the flat file's content into `phases/phase-<N>-<slug>/plan.md` and delete the old flat file. Update the pointer in `progress.md`. User confirms before promotion.
- **No reverse demotion.** Folder-shape phases stay folders. A rare manual revert is possible but not automated.
- **Supplementary files inside a phase folder are NOT read by default.** Only `plan.md` is the entry point. If a supplementary file holds critical context, `plan.md` must explicitly link to it so resume picks it up.
- **Slugs must be unique across phases.** Agent proposes slugs and asks the user when two are similar.
- **Ids never change or disappear.** New phases come from `spec.ts phase add` (next integer, or `--after 7` → `7a`); `phase split` keeps the original id and adds lettered parts. Phase lines in `progress.md` are top-level only: a nested `- [ ] Phase …` line is invisible to the tools, and the doctor warns about it.
- **Every phase ships something.** A **code phase** (the default) is a change set that leaves the tree functional + tested at its end; its sub-checkboxes are each sized to one TDD commit (red → change → green → commit). A **task phase** (`code: false` in its frontmatter) delivers something real outside the repo — a published page, a recorded video, sent emails, a signed agreement — and each sub-checkbox is ticked with its evidence (a link, date or file). One spec can mix both, joined by `needs` edges.
- **Never** a "Verification", "Manual QA", or "Open PR" phase, code or task, for checks the branch can already run. They stay in the phase that builds the thing, or in `pr-opening.md`. The doctor warns about task phases named like one.
- **A check only the release makes possible is its own task phase.** Ask of every check: *what has to exist before this can pass?*
  - The branch is enough (tests, local Playwright, a remote sandbox or preview that runs the branch): it stays in the implementation phase. "Remote" or "browser" alone moves nothing.
  - It needs this very change merged, published or deployed (the installed package holds the fix, the live service works under its real role): it can't sit in the phase that ships the change, because the PR would wait for a check that waits for the PR. Give it a follow-up (`11a`, `code: false`, no `pr`) with `needs-merged: [11]` or `needs-deployed: [11]`, the original acceptance criteria and the name of who records the result. Phases that relied on the check now need `11a`. An approval for that check moves with it.
  - Code the check turns up is a new code phase. Never a follow-up just to wait, open a PR or repeat tests.
- **Record ordering edges** in the phase file's frontmatter (*Phase edges* below). Never hand-write "parallelizable with"; it is computed.
- **On the board**, a phase's tasks, edges, PR group and deployed day live in its record document; the phase file keeps the goal, Outcome, guidance, files to touch and notes, with one sentence where the Deliverables were. Task ids are `<phase>.<n>` and stay with a task that moves.

## Phase edges

Each phase file starts with frontmatter that holds only hard constraints:

```yaml
---
needs: [2, 3, competitions-content-publishing-safety#2]  # must be ticked first; local ids, spec#phase or a whole spec
needs-merged: [2]           # its work must be proven merged on the default branch, not just ticked
needs-deployed: [2]         # must be ticked and deployed (blue/green, bake time), not just merged
same-files-as: [5]          # no logical dependency, but edits the same files: lands after 5, not alongside
pr: B                       # PR group; pr-opening.md's split comes from these (code phases only)
due: 2026-10-15             # optional; only for a real date
code: false                 # optional; marks a task phase (default: code)
playbook: growth            # optional; adds a project playbook to this phase's execute pack
cloud: false                # optional; needs a deploy, a tunnel or a person's computer, so no cloud worker gets it
gate: design                # optional; a person approves before it goes on: design | outward
---
```

- **Keep the kinds separate.** A logic dependency is `needs`. "Wait for the merge" is `needs-merged`: a green, held or closed PR does not end it, and the board records the proof itself when the PR merges. "Wait for the deploy" is `needs-deployed`. "Both touch `UserController.java`" is `same-files-as`, which is not a dependency. Soft preferences ("nicer if 5 lands first") stay as prose in the body.
- **Write `needs: []` for a phase with no dependencies.** A phase without frontmatter, in a spec where other phases declare edges, is treated as needing every earlier phase.
- **Deployed** is a marker right after the pointer on the ticked phase line in `progress.md`: ``- [x] Phase 2 — Aggregate → `phases/…` · deployed 2026-09-20``. `update` adds it with `spec.ts phase deployed` once the user confirms the deploy.
- **Parallelism is computed.** `spec.ts ready <name>` prints the ready set, the waiting phases with reasons, and the PR groups. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts ready <name> --order` prints the build order instead, read-only: batches that run side by side, the longest chain, the lanes (PR groups, ship-alone ones marked), `Ships alone?` suggestions, phases with no lane, same-files pairs and what waits on other specs.
- **A whole spec** (`needs: [gift-cards]`) works even before that spec has phases, e.g. a spec still in prep: the phase waits until the spec is finished (status `done`, `good-enough` or `abandoned`, or every phase ticked). Once its phases exist, narrow the ref to `<spec>#<phase>` when only part of it is needed.
- **Gates.** `gate: design` (the design is agreed before building) or `gate: outward` (it publishes, sends or deploys on a person's word) marks a phase that needs a person's approval. It is metadata like `code`, not an edge. Record the approval as a deliverable starting `Gate:`, e.g. `- [ ] Gate: design agreed with Anton`; `phase tick` refuses a `Gate:` item without `--evidence "<who approved, when>"`, except on the board when its gate question holds the answer. A crew worker that reaches an open `Gate:` item parks the phase (execute.md → *Crew worker*); an interactive session asks.
- **On the board** the edges are fields of the phase's record document (`needs` always written out, even when empty), set with `phase set`; the deployed marker is its `deployed` day, set with `phase deployed`. The frontmatter keeps `gate`, `code`, `cloud`, `due`, `playbook` and `shape`. `cloud: false` is only read there, from the default branch for a crew.
- **Checks.** The doctor and the spec-file check flag references that don't resolve, `needs` cycles, an unknown `gate:` kind (error) and a gated phase with no `Gate:` item (warning).

## Ledger entry format

Every ledger entry lives at `ledger/<kind>-<slug>.md` with required frontmatter:

```markdown
---
kind: gotcha | principle | domain | decision | workaround | <free>
applies-to: [general] | [phase 5+] | [phase 6, 7] | [general, load-bearing]
created: <spec-bump.sh --now>
superseded-by: <filename>   # optional — marks this entry as deprecated
---

# <Title>

<body — short, usually 5-30 lines>
```

### `applies-to` grammar

The bracketed value is a comma-separated list of free-form scope tokens. Resume uses it to filter the INDEX and decide which entries apply to the current phase.

- `[general]` — applies to all phases.
- `[phase N]` — exactly one phase.
- `[phase N, M, P]` — enumeration of specific phases.
- `[phase N+]` — phase N and all later phases (forward-open).
- `load-bearing` — composable modifier. When present, the entry is always surfaced regardless of phase filter. Example: `[general, load-bearing]`, `[phase 5+, load-bearing]`.

Pick the **narrowest correct scope** at write time. Use `[general]` only when the learning truly applies to every phase. Use `load-bearing` sparingly — it's for mission-critical knowledge that an agent must see regardless of which phase they're working on.

### INDEX row format

`ledger/INDEX.md` is the warm cache. One row per entry, grouped by kind via section headings:

```markdown
# Ledger Index (layout v1)

## Gotchas
- `gotcha-money-parsing.md` — [general] — parseFloat drops centavos; use strict regex

## Principles
- `principle-no-schema-without-fixtures.md` — [general] — observe real source data before writing transforms

## Domain
- `domain-invoice-line-mapping.md` — [phase 6, 7] — Momence line_item → ticket_type vs class_pass

## Decisions
- `decision-csv-pivot.md` — [phase 8+] — API path abandoned; CSV authoritative

## Workarounds
- `workaround-momence-rate-limit.md` — [phase 6, 7] — sleep 1s between pages until v2 API lands
```

Keep each one-line summary under 80 characters.

### Write discipline

- **Update in place when a near-duplicate exists.** Before creating a new entry, scan INDEX for overlapping scope + kind and edit the existing entry if one fits.
- **Lessons about the codebase go to the project ledger.** Before writing a `[general]` entry, decide whether it is about this feature or about the code any spec might touch: a tool, a framework trap, a CI or deploy behaviour, a test helper. The second kind follows *Project ledger → Write path* instead.
- **Timestamp** `created:` with `spec-bump.sh --now` — never by hand.
- **Never delete entries.** A replaced entry gets `superseded-by: <new>`, and its INDEX row ends with `[superseded → <new>]` (``- `decision-a.md` — [phase 3] — old call [superseded → decision-b.md]``). Packs hide a row by that text, never by the field, and the doctor warns when the two disagree. `superseded-by: none` (or `null`, `-`) means live.
- **Append to INDEX whenever a new ledger file is created.** Keep the row format consistent.

## Priority, due dates and owners

A spec's `CLAUDE.md` may carry `priority: p0 | p1 | p2 | p3` (`p0` is the most urgent; cards and tags use the same scale) and `due: YYYY-MM-DD`; a phase file may carry `due:`. All optional, and only set when someone actually decided them. With the board on, a spec's priority and due date come from the open cards that cover it (the best priority, the earliest day; `card update` changes them), and `CLAUDE.md`'s only count while no card covers the spec or it is joined but not yet upgraded to record layout 4. The list view sorts by them, the status table shows an open phase's due day, and the doctor warns when a date has passed on unfinished work. A spec's `CLAUDE.md` may carry `owner: <name>`, set only on someone's word ("that's mine", "assign this to Taras") through `spec.ts owner`, never by hand and never to the spec's creator: a spec ships with no owner, and no owner means anyone may take it. Phases and backlog ideas carry no owner. The board marks an owned ready row `(<owner>)` and a malformed owner `(owner?)`. A spec's `CLAUDE.md` may also carry `focus: must | should | could`, its band in the team's focus set ([list.md](list.md) → *Focus*); `spec.ts focus` writes it, never a hand edit. A 2.37.0 number reads as `should`, and the doctor warns.

## Backlog

`docs/specs/_backlog/<slug>.md` holds ideas that don't deserve a spec yet: `title`, optional `tags`, `priority`, `due`, and under 120 words of body. [idea.md](idea.md) captures, closes and drops them; `prep` promotes one into a spec. Ended ideas move to `_backlog/_closed/` with a `resolution:` line. The spec-file check validates both folders.

With the board on, a new idea is a card with `commitment: idea` instead (*Tools* → Cards). Existing files stay and are listed beside the cards; each becomes a card (`card import`) the next time it is touched, and the list hides a file a card came from.

## Relations between specs

Specs form a graph. The spec that depends on, belongs to, or replaces another one declares the link in its `CLAUDE.md` frontmatter. The other side never writes it: needed-by, children and superseded-by are computed.

```yaml
part-of: directory-accounts                          # parent or umbrella spec (at most one)
needs: [competitions-content-publishing-safety#1-2]  # must land first; whole spec or phases
supersedes: [directory-front-doors#4-5]              # this spec replaces that work
related:                                             # anything else, with a one-line why
  - organizer-profile-redesign: owns the brand page visuals
```

- **References** are `<spec>` or `<spec>#<phase>`. `<phase>` is an exact phase id (`2b-pre`) or a numeric range (`4-5`, which includes `4a`). A bare `<spec>` may name a spec with no phases yet; it stays open until that spec is finished.
- **Four types only.** Prose may still explain a relation, but the frontmatter entry is what counts.
- **An umbrella** is a spec whose children declare `part-of` it. Nesting needs nothing more.
- **When the other side's work moves** (a phase dissolved, split or renamed), update the declaring spec's reference. The doctor flags references that no longer resolve.

**Lifecycle.** `status:` says where a spec is in life (taxonomy → *status*). Two optional one-line notes say the rest:

- **How a spec ended.** `done` shipped; `good-enough` shipped its main part, leftovers went to the backlog; `abandoned` didn't ship. When another spec took the work, that spec declares `supersedes: [x]` and x reads "superseded by" it; otherwise x carries `dropped: "<one-line why>"`. The doctor warns on an abandoned spec with neither, and on `dropped:` anywhere else.
- **`stale: "<what is out of date>"`** flags an open spec whose text no longer matches the code or decisions while work remains. It is health, not a status: the board offers its review in place of its phases, the packs print a `Stale:` line, and the review that re-plans it deletes the line. The doctor warns on `stale:` on a finished spec.

Claude reads the graph through `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts graph …`. The user never calls it.

- `graph <name>`: links in both directions, which `needs` are still open ("Blocked by"), and undeclared overlaps (open specs whose `code-map.md` lists the same files).
- `graph files <path…>`: which specs' code-maps list these files. Prep uses it to find neighbors.
- `graph suggest <name>`: specs this spec mentions in prose without declaring a relation.

The graph appears in the resume and execute packs. Review uses it to load neighbors, and the doctor and spec-file check validate it.

## Project ledger

`docs/specs/_ledger/` holds lessons about the codebase that any spec can hit. It is shared by every spec in the repo, including `*/docs/specs/` roots. Names starting with `_` are never specs.

```markdown
---
kind: gotcha | principle | decision | workaround | <free>
paths: [backend/**/db/migration/**]        # globs, relative to the repo root; what the lesson is about
seen-in: [ach-direct-debit, lead-follow-up] # specs that hit it
created: <spec-bump.sh --now>
enforced-by: <path to a check>             # optional; once set, recall stops showing it
---

# <Title: the rule, stated plainly>

<first paragraph: the rule and the fix in 1–3 sentences; recall shows this paragraph>
<then why it bites, with evidence>
```

There is no project `INDEX.md`. Every branch would append to it, and GitHub's PR check ignores `merge=union`, so it conflicted on every spec PR. The lesson files are the index: `grep '^paths:' docs/specs/_ledger/*.md` lists each one with its globs, and `lessons recall <file…>` gives the lessons for given files.

### Write path

1. Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons similar <slug or title words>`.
2. **A listed lesson says the same thing** → `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons add <that entry.md> <spec-name>`. Edit the lesson's body only if you learned something it lacks.
3. **Nothing matches** → write the lesson with the Write tool at `docs/specs/_ledger/<kind>-<slug>.md` (`kind`, the narrowest `paths` you can defend, title, first paragraph), then run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons add <entry.md> <spec-name>`. Pass `--summary "<under 80 chars>"` when the title is longer (it shortens the pointer row).

`lessons add` does the bookkeeping in one validated write: `created:` when missing, the spec in `seen-in`, and the spec ledger's pointer row (``- `docs/specs/_ledger/<entry>.md` — [general] — <summary>``) under the kind's section. It lists close matches without refusing; if one says the same thing, fold the new lesson into it, remove the new file and its pointer row, and run step 2. Don't copy the lesson into the spec ledger.

Without Bun, list `docs/specs/_ledger/` for step 1 (file names are descriptive slugs), then do the bookkeeping by hand: `created:` from `spec-bump.sh --now`, `seen-in`, the pointer row.

### Graduation

A lesson that recurs belongs in code, not prose. Once a project lesson's `seen-in` reaches 3 specs and it has no `enforced-by`, it becomes a graduation candidate (`spec.ts lessons candidates [<spec> | <file…>]`). Create offers a guardrail phase for candidates the new spec touches, and review raises them as a fork. When the guard lands, set `enforced-by:` to its path. The doctor checks that path exists, and recall stops showing the lesson, so the ledger shrinks as the codebase learns.

### Recall

Lessons reach a session in three ways. None of them needs anyone to ask.

- **Before an edit (hook).** Registered by this skill's frontmatter. When Claude is about to Write or Edit a file outside `docs/specs/`, the hook matches the path against every lesson's `paths` and adds up to 3 matching lessons as context. Each lesson is shown once per session. The hook is silent when nothing matches and never blocks an edit.
- **Execute pack.** Lists the lessons that match the files the picked phase names.
- **Prep and review.** Recon agents grep `^paths:` in `docs/specs/_ledger/`; the prior-art reviewer gets `lessons recall` output for the spec's code-map files.

## in-flight semantics

- **One file per phase:** `in-flight/phase-<id>.md`; a session with no phase (PR gate) writes `in-flight/pr-<group>.md`. A session writes only its own file, so two sessions on one spec never touch the same lines. Sections in one shared file conflicted in a git merge test.
- **Ephemeral pending state only.** Half-wired code, open session questions, "pick up from here" notes, environment state.
- **Overwritten on each handoff.** Not appended to.
- **Deleted at clean boundaries.** Clean boundary = all current-phase sub-checkboxes done AND no staged-but-uncommitted spec changes AND no open questions flagged this session. No file means nothing pending. A note that outlives its phase (a deploy still to do) keeps the file; the doctor warns only once every phase is done.
- **Readers.** The execute pack shows the picked phase's file, its PR group's and a legacy one, and names other phases' files by path; resume shows them all; the doctor checks every one. A pack never cuts a note: one too large to show is named by path, to be read in full before acting.
- **Legacy `in-flight.md`** (one file for the whole spec, from before the split) stays readable everywhere. A handoff moves its own phase's part into its file and deletes the legacy file once nothing pending is left in it.
- **Git is the archive.** Past contents are recoverable from `git log -p -- in-flight/`.
- **On the board** (from record layout 3), a phase's note is its record document's `handoff`, written by `phase note`, and its questions are question documents: every tree's pack reads them there, whatever an in-flight file in that tree says. A spec joined earlier gets its default branch's notes and parks copied over by the next command that writes it. PR-group and legacy notes stay files.

## pr-opening.md semantics

- **The PR-readiness gate — not a phase.** Verification the branch can run, QA, and PR-opening never appear as phases (see Per-phase entry rules); their content lives here.
- **Two sections only:**
  - **Spec state** (< 20 lines) — the suggested PR split (from the phases' `pr:` fields, listed by `spec.ts ready <name>`), one `PR #<n> · <branch>` line per PR, added once by the session that opens it (execute.md §10), and pr-babysit's merge records. A joined spec has neither line: its PR documents hold them (*Tools* → Spec fields on the board). Phases done / left are not hand-written here: `progress.md`, status and the board show them, and a per-session refresh collided between parallel sessions.
  - **Pre-PR checks** — checkboxes scoped to the subprojects the spec touches (derive from `code-map.md`). Ticked before the PR opens: a draft unless project settings say `pr.draft: false`. Never straight to `main`.
- **Project-scoped checks.** The concrete checks depend on which build targets the spec touches. If the project defines canonical checks (a `.claude/` convention, a CI manifest), use those; otherwise default, per touched module, to: tests pass · lint + typecheck/compile · any feature-specific e2e.
- **Scaffolded by create; written at the PR moment.** Not immutable — it's a live gate, edited in place when a PR opens or merges and when pre-PR checks are ticked. A spec whose phases are all task phases opens no PR and has no `pr-opening.md`.

## reviews/ and research/ semantics

- **On-demand folders.** Created on first review/research write. Not scaffolded at spec birth.
- **Grouped by phase.** Execute-mode notes live in `research/phase-<N>/` — `YYYY-MM-DD-<chunk>-recon.md`, `YYYY-MM-DD-<chunk>-preflight.md` and `YYYY-MM-DD-<chunk>-council-plan.md`, where `<chunk>` is the chunk's first sub-item id or a short slug. The folder is the index: no INDEX file to keep in sync. Prep and deep-research snapshots stay at the `research/` root. Specs with older flat execute notes keep them where they are — new writes only.
- **Filenames:** `YYYY-MM-DD-<slug>.md`. Slug derived from the dominant theme (e.g., `phase-5-readiness`, `integration-boundaries`). Review slugs are always auto-derived (fallback: `phase-<N>-collegium`); research slugs may be confirmed with the user if ambiguous.
- **Fixed research names**, so every spec's research reads the same:

  | What | Where and name |
  |---|---|
  | Prep implementation wave | `research/YYYY-MM-DD-wave-<N>-<slug>.md` |
  | Prep craft wave (naming, fixtures, extraction) | `research/YYYY-MM-DD-craft-<slug>.md` |
  | Addendum to an earlier wave | `research/YYYY-MM-DD-wave-<N><letter>-<slug>.md` (e.g. `wave-5b`) |
  | Execute recon for a chunk | `research/phase-<N>/YYYY-MM-DD-<chunk>-recon.md` |
  | Execute preflight for a chunk | `research/phase-<N>/YYYY-MM-DD-<chunk>-preflight.md` |
  | Execute persona council for a chunk | `research/phase-<N>/YYYY-MM-DD-<chunk>-council-plan.md` |

  Prep's overlap check is a `## Neighbors` section inside the wave snapshot, not a file of its own.
- **Written once, immutable, never deleted.** The file is the source of record. Do not edit after writing.
- **Extraction step:** after writing a review/research file, distilled actionable findings are copied into the ledger as separate entries; the report itself stays untouched. Review extraction is autonomous — findings are applied to the spec + ledger and committed without prompts (see review.md); research extraction may be offered interactively.

## Handoff brain-dump redirection

Handoff reflection is preserved but redirected. Reflection content goes to:

- **Ledger entries** for anything durable:
  - Business decisions / pivots → `ledger/decision-<slug>.md`
  - Hard-won gotchas → `ledger/gotcha-<slug>.md`
  - Standing rules that emerged → `ledger/principle-<slug>.md`
  - Newly understood domain facts → `ledger/domain-<slug>.md`
- **`in-flight/phase-<id>.md`** for ephemeral state only: half-built code, "pick up from here" instructions, open session questions.

Handoff **must not**:
- Append anything to `progress.md` (no handoff blocks, no session logs)
- Forward-cite ledger entries for phase N+1 (that's resume's job at pickup time)
- Read or prepare the next phase's context

## On-demand creation rules

| Artifact | Scaffolded at spec birth? |
|---|---|
| `CLAUDE.md` | yes |
| `design.md` | yes |
| `technical.md` | yes |
| `progress.md` | yes |
| `pr-opening.md` | yes — by `create` (scaffolded with the pre-PR checks) |
| `code-map.md` | yes (empty table with header) |
| `phases/` | yes |
| `phases/phase-<N>-<slug>.md` or `phases/phase-<N>-<slug>/plan.md` | yes — one per planned phase |
| `ledger/` | yes |
| `ledger/INDEX.md` | yes (header only) |
| `seed.md` | no — written by another spec's session when it spins this one off |
| `product-brief.md` | no — created by `prep` before the spec body exists |
| `in-flight/phase-<id>.md` | no — created by handoff when its phase has pending state |
| `reviews/` | no — created on first review write |
| `research/` | no — created on first research/recon write (deep research, `prep` waves, or `execute` phase recon) |
| `research/phase-<N>/` | no — created by the first `execute` recon or preflight note for phase N |
| Phase folder supplementary files | no — added during execution when needed |
| Individual `ledger/*.md` entries | no — created during update/handoff when a learning emerges |

## When the folder doesn't match this layout

If `docs/specs/<name>/ledger/INDEX.md` is absent, the spec predates this layout. Do not improvise — read [legacy-layout.md](legacy-layout.md) for the detection rule, the no-migration policy, and the per-mode fallbacks. Nothing in that file applies to specs that have a ledger.

## Shared conventions

- **Lifecycle:** `prep` (folder + brief + recon; a spun-off spec starts from `seed.md`) → `draft` (spec written) → `active` (implementing) → `done`/`good-enough`. Prep is optional but recommended for non-trivial specs; `create` can run cold.
- **Stage vs. status:** the stage is read from the files (no `progress.md` = prep; no ticked box yet = draft). The `status:` field only ever holds a value the project allows. When a project taxonomy (`.claude/taxonomy.md`) lists `status` values, use only those: write the stage name when it is listed, otherwise `active` until the spec is `done` or `good-enough`.
- **Timestamps:** never write by hand. `bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh <spec-name>` bumps `updated:` in the spec's `CLAUDE.md`, on a status change or a review or prep rewrite only; never per session, since parallel sessions collided on that line; `bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh --now` prints the canonical timestamp for any other field (ledger `created:`, stub frontmatter).
- **Taxonomy values:** use the controlled vocabulary injected at the top of this file.
- **Spec location:** `docs/specs/<name>/`
- **Style:** direct, opinionated, no filler. Use "we" for decisions, "they" for users.
