# spec-driven — Cross-Spec Roadmap (v2.21 → v2.27)

> **History, up to 2.104.0 (2026-12-23).** Planned work is on the board: `/spec list`. What later releases changed is in the [merged PRs](https://github.com/anton-haskevych/spec-driven/pulls?q=is%3Apr+is%3Amerged) and in `docs/specs/`.

Source: research across 30 recent CRM Dance specs plus counts over all 265
(2026-09-23). Visual plan: https://claude.ai/artifact/LnumkQcRdkxDYsk4Lu9dvR

The loop inside one spec works. The failures happen between specs: lessons stay
locked in one spec's ledger (986 `[general]` entries, the same gotchas found 3–8
times), relations between specs live in prose (368 links, 0 structured), and the
next step is picked linearly.

## Rules for every release

- **Agentic only.** The user's interface stays `/spec prep | review | execute | handoff`.
  Tools run from a mode's flow or from hooks declared in `skills/spec/SKILL.md`
  frontmatter. Those hooks register only when `/spec` is invoked, so a session
  without `/spec` gets zero extra context.
- **One fresh session per chunk.** No compaction, no branch-to-spec mapping. Hooks
  key on file paths. One `SessionStart` hook exists, only for reopened sessions: the
  hooks of a skill are gone when a session is reopened, and it has to hear what happened
  to its spec meanwhile. It ends at once in a session that follows no spec.
- **Bun + TypeScript, zero dependencies.** `Bun.YAML` parses frontmatter and
  `Bun.Glob` matches paths. Tools live in `skills/spec/tools/` and are addressed as
  `${CLAUDE_SKILL_DIR}/tools/…`.
- **Fail open.** Hooks and injected commands always exit 0. A failing injected
  command would abort the skill, so errors print a fallback line instead.
- **Degrade gracefully.** Codex and cloud sessions don't run skill hooks or `!` commands;
  every flow keeps its manual read path as the fallback.
- **Each release builds on the last** and is published: version bump → push →
  marketplace sync → Codex refresh.

## Releases

All shipped 2026-09-24. 2.27.1 fixed the skill hooks' script path (`${CLAUDE_SKILL_DIR}` is empty inside hook commands; they use `$CLAUDE_PLUGIN_ROOT`). Both hooks and the context pack are verified in live Claude Code sessions.

| Version | Change | Builds on |
|---|---|---|
| 2.21.0 | **Foundation.** Bun tool core, `doctor`, spec-file check hook (PostToolUse), session-lifecycle section, stage derived from files so `status` only holds values the project allows | — |
| 2.22.0 | **Context pack.** `resume`/`execute`/`review` start with the exact context injected at skill load | 2.21 core |
| 2.23.0 | **Project ledger.** `_ledger/` with `paths:` + `seen-in:`, promote/dedupe on write, recall by path (PreToolUse hook + context pack + prep + review) | 2.21, 2.22 |
| 2.24.0 | **Spec graph.** `part-of / needs / supersedes / related` frontmatter, computed reverse links, stale/dangling/overlap checks, prep overlap wave, review neighborhood, "blocked by" in the pack | 2.21–2.23 |
| 2.25.0 | **Phase edges + ready set.** Phase frontmatter `needs / needs-deployed / same-files-as / pr`, computed parallelism, ready set replaces "first unchecked phase" | 2.24 |
| 2.26.0 | **Guards.** `enforced-by:` on lessons; lessons seen in 3+ specs become graduation candidates surfaced in review | 2.23 |
| 2.27.0 | **Playbook.** Named gate blocks for `pr-opening.md`, phase archetypes, fixed research names | 2.24 |

## Next: specs as the tracker (2.28 → 2.30)

Plan: https://claude.ai/artifact/MuwvKTZM6Tnnxqvjsqijbi. The plugin stays development-first and domain-free; projects add their own kinds of work through playbooks.

| Version | Change | Status |
|---|---|---|
| 2.28.0 | **Backlog and list view.** `_backlog/` ideas, `/spec idea`, `spec.ts list` (priority, due, JSON), optional priority/due on specs and phases, thin sub-command skills for the `/spec` menu | shipped |
| 2.29.0 | **Task phases.** `code: false` on a phase: no TDD or PR gate, ticked with evidence; guard against QA/PR phases | shipped |
| 2.30.0 | **Tag playbooks.** `_playbook/<name>.md` with `match:` on taxonomy values, injected into the context pack | shipped |

Next, outside the plugin: CRM adds a `growth` domain, `docs/specs/_playbook/growth.md`, and points `/growth` at specs instead of Linear.

## Loop automation (2.31 → 2.33)

Shipped together as 2.33.0 on 2026-10-01 (PRs #3, #6).

Spec: `docs/specs/spec-loop-automation/`. A read of 52 CRM sessions found the loop's routine chores rebuilt by hand in session after session. These releases move them into the plugin. Each command is named in the one mode step that uses it, and hand edits stay allowed: a command earns its place only by removing a repeated, observed failure.

| Version | Change | Status |
|---|---|---|
| 2.31.0 | **Context pack always loads.** `execute`, `execute phase15`, `my-spec.` and `x phase 2 execute` parse the same in the tool and in SKILL.md; an unnamed `execute`/`resume`/`status` uses the one spec the branch's changed files belong to | shipped (in 2.33.0) |
| 2.32.0 | **Spec-file writers.** `spec.ts phase tick\|deployed\|add\|split` and `lessons add`, each validated before it writes | shipped (in 2.33.0) |
| 2.33.0 | **Project settings and remote.** `_playbook/settings.md` (docs home, draft or ready, merge method, external checks, after-merge and bootstrap gates), `.gitattributes` union for INDEX files, `pr-status`, handoff runs `push` / `publish-docs`, and a plain-words Outcome line per phase | shipped |

Then CRM adopts it: settings, gates, `.gitattributes` (spec phase 10).

## Spin-off (2.34)

Shipped as 2.34.0 on 2026-10-01 (PR #7).

Spec: `docs/specs/spec-spin-off/`. Two CRM sessions on 2026-09-30 needed new specs mid-work and each improvised it: prepped inline on a full context, or wrote stub briefs that dropped the user's words, the rejected options and what the parent needed.

| Version | Change | Status |
|---|---|---|
| 2.34.0 | **Spin-off.** A session that needs a new spec writes its `seed.md` (+ inherited wave 0), links it with `needs`, and `spec.ts launch prep <name>` opens a fresh session (iTerm tab, tmux, Terminal.app). Prep starts a seeded spec from the seed. Phase `needs: [<spec>]` resolves on a spec with no phases yet | shipped |

## Spec board (2.35 → 2.36)

2.35.0 shipped on 2026-10-01 (PR #8).

Spec: `docs/specs/spec-board/`. Parallel sessions across worktrees had no shared view of which phase is where, what can start and what waits on what. `/spec list` becomes a board of every open phase, the same from any checkout.

| Version | Change | Status |
|---|---|---|
| 2.35.0 | **Board.** `/spec list` shows lanes (in flight, ready, blocked, needs you) built from `origin/<default>` plus every worktree's unmerged spec docs; ready ranked, ★ when clear of work in flight, `in <worktree>` when a need is ticked only there; `spec.ts board [<lane>] [--json] [--local]` for agents | shipped |
| 2.36.0 | **PRs, sessions, claims.** PR and session cells, needs-you actions (merge, fix CI), phase claims (local and on origin) so parallel sessions don't pick the same phase, tree placement and prune, `launch execute <spec> <phase>` into the placed tree, *Next sessions* endings | shipped |
| 2.41.0 | **Per-commit gate.** Settings key `gates.per-commit` names the `gates.md` section a session runs after each unit (pack `Settings:` shows `each commit: gate <name>`; the doctor errors when the section is missing). Execute §6 runs that gate's lines for the subprojects touched and the affected slice elsewhere, never the full suite per commit: that belongs to the PR gate or CI. The green check stays mandatory. A ticked `gate:` line with ` — evidence` after it no longer reads the evidence as gate names | 2.40.0 |
| 2.40.0 | **Idle claims under needs you.** A session on this machine that holds a live claim and has been idle for 2+ days shows as `claim idle 3d · <spec> · <phases> → switch to <session> or take it over`, one row per session. Busy sessions, unreadable sessions and `--local` never flag anything; board-wide, focus set or not | 2.39.0 |
| 2.39.0 | **Focus bands.** `focus:` holds a MoSCoW band, `must`, `should` or `could`, instead of a rank: `spec.ts focus add|move <spec> <band>`, `focus drop <spec>`; `--top` / `--after` are gone. FOCUS prints MUST / SHOULD / COULD sub-headers and orders each band by overdue, due date, priority, name; a focus spec's ready row notes its band. A 2.37.0 number reads as `should` with a doctor warning | 2.38.0 |
| 2.37.0 | **Focus set and FOCUS lane.** A team's ranked focus set lives as `focus: <rank>` in each spec's `CLAUDE.md`; `spec.ts focus add|drop|move` commits it straight onto `origin/<default>`, one file per write. `/spec list` opens with a FOCUS lane: per focus spec, progress, what is happening now, and who is on it (this repo's sessions on this machine, a teammate's remote claims, open linked PRs by author). Focus specs rank first among ready rows; `board focus --who <name|me>` filters to one person. No `focus:` anywhere → the board is unchanged | 2.36.8 |
| 2.36.8 | **`list --local` shows the board.** `list --local` printed an empty table (the flag became the filter); it now prints the board without fetching, and an unknown `list --` flag prints usage. Groundwork for the focus lane: shared session label, sessions-per-tree, deploy waits, age, spec summary, PR cell and launch-title helpers, each with a test | 2.36.7 |
| 2.36.7 | **Publishing after merging main.** `publish-docs` bases its snapshot on the merge-base with main once the branch's last snapshot is already on main, so another spec's snapshot (or main's own spec edits) brought in by merging main no longer reads as this branch's change and no longer refuses as `diverged on main` | 2.36.6 |
| 2.36.6 | **Git failures say why.** A failed push reports git's `! [rejected] … (non-fast-forward)` line instead of the `To <remote>` line git prints first; other git failures report the first `fatal:` / `error:` line | 2.36.5 |
| 2.36.5 | **A running local stack doesn't hold the tree.** A session whose turn is over but whose background shell still runs (status `shell`) no longer blocks the next phase in its tree; unknown statuses still do | 2.36.4 |
| 2.36.4 | **Controller tabs check claims.** A session that handed off may stay open to answer and launch; before it writes in a tree again it runs `claim list`, and if another live session holds the tree it asks instead of writing. No guard hook until that failure recurs | 2.36.3 |
| 2.36.3 | **Launch keeps your place.** The iTerm launch writes into the tab it created (two launches at once no longer type into one tab), returns focus to the tab you were in, and reports `Launched: iTerm tab N (⌘N)`. tmux opens the window detached; Terminal.app stops activating itself | 2.36.2 |
| 2.36.2 | **A tree is held by work, not an open tab.** A session left open after its handoff no longer blocks the next phase in its tree; refusals name the reason (claim, mid-task, uncommitted changes). Prune still keeps any tree with a tab open, and every tree when sessions can't be read. The board knows its caller. One winner on a stale claim (per-claim lock) | 2.36.1 |
| 2.36.1 | **No project ledger INDEX.** `lessons add` stops writing `docs/specs/_ledger/INDEX.md`; prep, review and the doctor read the lesson files. GitHub's PR check ignores `merge=union`, so that one file made every spec PR conflict and skip CI | shipped |

## PR babysit (2.42)

Spec: `docs/specs/pr-babysit/`. Every PR went through CI differently: hand-made wait loops, crons on
non-required checks, drafts that never ran CI, failing checks pasted back by hand, and merges on heads CI
never checked. The PR step becomes one owned procedure (`skills/spec/babysit.md`) with tools under it, and
one decision from the user.

| Version | Change | Status |
|---|---|---|
| 2.42.0 | **PR babysit.** The PR gate asks one question per PR group: babysit it, draft, or merge now. On babysit the handoff runs in full, then `launch babysit <spec> <group>` opens a session in the group's existing tree that holds a `pr-<group>` claim, waits with a background `pr wait`, re-runs infrastructure failures only (`pr rerun`), runs `gates.ci-triage` and fixes failing tests, resolves conflicts with main, merges pinned to the green head (`pr merge`, merge line on main) and reports once. `pr status` shows every check by state with one verdict shared with the board; `pr log` is the timeline; the board shows a babysat PR as `babysitting` with no merge/fix row | shipped |

## Oversee crew (2.43–2.44, 2.46–2.48)

Spec: `docs/specs/oversee-crew-spec/`. On 2026-10-11 one CRM session ran three spec lanes and their
babysitters by hand for 5½ hours: approvals relayed by message were refused, a deploy rule arrived after
the deploy, questions were lost or asked eight times, and slots sat idle. `/spec oversee-crew` makes that
run a written procedure on background sessions, with Anton answering one batch at a time.

| Version | Change | Status |
|---|---|---|
| 2.43.0 | **Overseer, fast path.** `/spec oversee-crew` (`oversee-crew.md`, `crew-brief.md`): background workers from `launch … --bg --brief`, a background-Bash roster wait over `claude agents --json`, a four-part close-out, babysitters in the spec's ship mode, pause/resume, rotation on compaction. Every session pushes from its first commit (execute §1). `pr hold` labels a green PR for review; babysit takes `hold`; `deploy: { paths, gate }` limits deploy babysitting to infra PRs, which mark phases with `phase deployed --land` | shipped |
| 2.44.0 | **Ship mode and review state.** `ship: auto \| hold-for-review` in a spec's `CLAUDE.md` (doctor-checked) answers the PR question: execute §10 and handoff §4 ask only when it is absent. `spec.ts ship <spec> <mode>` lands it on main like `focus`; the overseer's ship answers go through it. The board reads `reviewDecision` and the `hold-for-review` label: held PRs show `awaiting review`, `approved → merge` or `changes requested → relaunch` instead of `checks pass → merge` (board JSON version 2). The overseer sends an approved held PR to an auto babysitter and relaunches execute with the review's comments | shipped |
| 2.46.0 | **Crew tools.** The overseer runs `spec.ts crew …` instead of written recipes: `crew wait <id…>` is the roster wait (ids as argv, so zsh can't break it), `crew tick` closes out, stops and removes finished sessions it launched, relaunches `next same phase` and refills worker slots from the board, printing only what needs judgement; `crew launch` writes the brief, places the tree and records the id; `crew check` is one close-out; `crew start` / `crew overseer` own `run.md` and follow a tab sent to the background, so a resumed overseer takes its own run over. Babysitter titles parse (`LaunchTitle.group`), and the babysit pack reads `hold` as a flag | shipped |
| 2.47.0 | **Gates and parking.** A phase can declare `gate: design \| outward` (doctor-checked; not an edge), and `phase tick` refuses a `Gate:` item without `--evidence "<who approved, when>"`, so an approval box can't be ticked by a prefix match. A crew worker at a fork or an open gate runs `phase park <spec> <phase> "<question>" --recommend "<answer>"`, which writes the question under `## Needs you` in the phase's committed in-flight note, then hands off; handoff keeps that section. The board drops a parked phase from ready and lists it as a `question` row under needs you; execute and resume packs show the question, then the answer `phase unpark` records. The overseer reads questions from those rows | shipped |
| 2.48.0 | **Standing go in settings.** `settings.md` carries `pr.ship` (the default ship mode for specs without `ship:`, read by execute §10, handoff §4, babysit and `crew launch`) and a `crew:` section: `workers`, `babysitters` (what `crew start` uses when no flag is given) and `self-approve`, the gate kinds a crew worker passes itself with `--evidence` naming the settings file, listed under *Say if wrong*. The doctor errors on a self-approve word that isn't a gate kind. The overseer starts from them and asks only what they leave open; with nothing open it starts without "go" | shipped |

## Self-driving loop (2.45)

Spec: `docs/specs/self-driving-loop/`. A read of 70 CRM sessions: "1 … go" pasted back ~35 times, parallel
sessions on one spec untangled by hand ~12 times, "what's the impact?" asked ~25 times and "yes" given ~12
times to questions with an obvious answer. PR A makes the loop move on one word and stop colliding.

| Version | Change | Status |
|---|---|---|
| 2.45.0 | **Pick by number, plain reports, no collisions.** Reply to *Next sessions* with row numbers ("1", "1 3"); create's next row is its review, and the board shows a spec nobody reviewed or started as one `review` row with each ready row's title (board v2). Execute applies preflight's defaults and stops only on its forks. Every work report opens with Impact / On merge / Left from the phases' Outcome lines; one rule in SKILL.md decides vs asks, with defaults listed under `Say if wrong:`. In-flight notes are one file per phase (`in-flight/phase-<id>.md`, `in-flight/pr-<group>.md`), read by packs, doctor and graph; sessions stop writing shared spec lines | shipped |

## Spec lifecycle (2.49)

Anton (2026-10-16): stale or outdated specs need "a good indication of what happened to it eventually, and
the ability to filter on its life cycle."

| Version | Change | Status |
|---|---|---|
| 2.49.0 | **Lifecycle notes.** `status:` stays the stage; an abandoned spec says how it ended (another spec's `supersedes:` shows as "superseded by", else `dropped: "<why>"`), and `stale: "<what is out of date>"` flags an open spec whose text drifted. `list stale` / `list abandoned` filter on it, the table marks ⚠ stale and how abandoned specs ended, `--json` carries `stale`, `dropped`, `supersededBy`. The board turns a stale spec's ready work into one `review` row (FOCUS shows ⚠ stale); packs print `Stale:`, execute proposes a review first, and the review that re-plans deletes the line. The doctor checks both notes | shipped |

## Owner split (2.50)

Anton (2026-10-17): his crew started workers on Taras's specs; each person must get only their own
work plus shared work, and be able to ask what the other is doing.

| Version | Change | Status |
|---|---|---|
| 2.50.0 | **Owners, assigned and read everywhere.** `spec.ts owner <spec> <name \| me \| none>` writes `owner:` on a spec's `CLAUDE.md` on main, only on someone's word; no owner means shared. "Me" is the git `user.name` (`runnerName`), fail-closed when unset. `crew launch` and `crew tick` start only the runner's or shared specs, and a launch of someone else's spec is refused naming the branch that holds its unmerged work. *Next sessions* and execute's top ready row read `board ready --for me`; plain `board` marks owned rows `(owner)` and hides nothing. `board --who <name\|me>` opens with that person's section: specs they own, what they have claimed or opened, and their PRs | shipped |

## Live board (2.53–2.60)

One shared record (`refs/spec-board/record` on origin) holds each joined spec's phases, tasks, edges and
ticks, so sessions on any tree or machine see the same plan. Off until a project's `settings.md` says
`board.record: on` (spec `live-board`, phase 5 turns it on for CRM).

| Version | Change | Status |
|---|---|---|
| 2.53.0 | **The modes use the commands.** Every plan change in every mode is one `spec.ts phase …` command that writes a spec's files or, once it joined, the record (SKILL.md → *Plan changes*); new `phase task` (add, reword, drop a task) and `phase set --needs-deployed / --same-files-as`. Execute, review and update join a spec at entry when the board is on; create writes a new spec's plan with `plan apply`; handoff runs `join --tidy`, which cuts a joined spec's files to the stub once no tree or `feat/<spec>*` branch still edits them; `record export [--unjoin]` is the way back; the doctor checks a joined spec against its record | shipped |
| 2.54.0 | **PRs and spec fields on the record.** A joined spec's `status`, `owner`, `focus` and `ship` live on the record (`spec-status`, `owner`, `focus`, `ship` write it, no commit on main); each PR group has a PR document that `pr open`, `pr merge`, `pr status` and the board's PR lists keep current, so a PR opened or merged on github.com moves it. The board places joined phases by `phaseStage`: a built phase stays in flight until its PR merges, and a built group nobody opened is a *Needs you* row. Record layout 2: a spec joined under 2.53 is upgraded by the next command that writes it, and a 2.53 plugin stops writing. `landOnMain` runs through `landOnRef` (5 tries, a timeout, no credential prompt) | shipped |
| 2.55.0 | **Questions and hand-off notes on the record.** A decision that waits on a person is one question document with its recommendation and, later, the answer quoted with who and when: `phase park` / `unpark` write it for a joined spec, `spec.ts question ask \| answer \| list` lists every joined spec's on every machine, an answer by id carries the version it read, and `crew tick` prints the open ones instead of the overseer copying them into `run.md`. A `Gate:` approval is an answered `gate` question about its task; the tick takes its evidence from it. `phase note` writes a phase's hand-off note: its in-flight file in files, its record document on the board, which every tree's pack reads. Record layout 3: the next write copies a joined spec's in-flight notes and parks from the default branch, join does the same, and a 2.54 plugin stops writing. The default branch's cache now holds in-flight notes, so a park landed on main shows on the board | shipped |
| 2.56.0 | **Cards, sources and tags.** What someone wants is a card on the record with its verbatim origin quote, tags and the spec or phases that cover it: `spec.ts card add \| import \| update \| source \| cover \| close \| drop \| tag \| list \| check`. The number is taken at the tip (two clones adding at once get c97 and c98), `card add` refuses offline, an assignee matches `board.people`, and contact details are refused. A joined spec's pack lists its covering cards with their quotes; the board proposes a close when every covering phase merged and flags a done card over an open phase. One priority scale `p0`–`p3` on cards, tags and specs. With the board on, `/spec idea` writes an idea card, a `_backlog` file becomes a card when next touched, and the list shows open uncovered cards beside the remaining files; every spec has a card (prep, join, `plan apply`) and reads its priority and due date from its cards. Record layout 4: a spec joined earlier gets its card on its next touch, and a 2.55 plugin stops writing | shipped |
| 2.57.0 | **Sessions and work not on the remote.** Every session has one document on the record (`sessions/<slug>.json`, named by the whole session key): who, machine, tree, branch, mode, the spec, the plan version it saw, when it last wrote, and the commits and edited files its tree holds that no remote has. Every write a session makes stamps it in the same commit (last write wins, so two sub-agents never conflict over it; no layout change, an older plugin just never writes one). `spec.ts session register <mode> <spec>` is run at entry by prep, create and review, which take no claim, so a spec's pack lists the other sessions on it with their mode (`Session: review by Anton on laptop …`); `session end` removes it at handoff. The board places a session by its claim, then its own document, joins other machines' sessions to their claims by session id for each person's FOCUS entry, and lists a tree holding work no remote has after three quiet hours under *Needs you* (this machine's trees counted afresh at board load) | shipped |
| 2.58.0 | **The page.** `spec.ts page [<card-id>]` opens the board in a browser: *Now* (what needs you, with the count in the tab title; today's sessions, red when quiet with unpushed work; moving cards with a square per covering phase), *Plan* (a row per tag by priority, folding open to a panel per covering spec, *Open* and *Done*) and one card at `/#c<id>` (origin quote, phases, waiting question, *Copy for Claude*). A `Bun.serve` server on 127.0.0.1 builds the HTML, checks the record tip every 5 s and pushes renders and a tick each cycle over server-sent events; a page without a tick for 15 s greys out. Its one write is answering a waiting question with the version shown, from its own address only. One server per clone on a stable port, reused, replaced on a new plugin version, gone after 2 h unused; `page --json` prints its model | shipped |
| 2.59.0 | **A board comes in with its numbers.** `spec.ts card load --file <docs.json> [--move-taken]` lands a prepared file of cards, sources and tags (record shape, keyed by id; `c01` = `c1`) in one batch at the tip, checked like `card check` first and never queued. A number already on the board refuses the whole load; `--move-taken` moves those cards with their sources and covers to the next free numbers and prints each `old → new`. A record commit now writes its blobs in one git call, and a write that must land whole may raise the 50-op cap | shipped |
| 2.60.0 | **The page reads right for a whole board.** *Now* lists only what really waits on someone: a done card whose covers name no phases no longer shows as "done, but still open", and its count matches its rows with one chip per person. *Plan* clamps long tag summaries and hides tags with no cards; a long card note opens from its first four lines | shipped |

## Reviews reach main (2.61)

Anton (2026-11-16): "It always needs to push after the review is done, always the specs need to get to the latest remote main." Four CRM reviews sat on local main for 24 h, unpushed; the board's unsaved-work row was on all along but buried at #78.

| Version | Change | Status |
|---|---|---|
| 2.61.0 | **Reviews reach main, every time.** `spec.ts sync-main` brings a checked-out default branch up to origin's (fast-forward, or a merge over its own spec-doc commits built like publish-docs', origin's tip first; refuses untouched on a local edit in the way, a conflict, code on main or no origin; never autostashes); prep, create and review run it at entry, so they read today's spec. Review §6 sends its commit to origin like handoff (`publish-docs` / `push`) and §7 leads with any refusal; a spin-off's seed is sent the same way. On the default branch `push` and `publish-docs` sync first, instead of failing with a bare git error. The board's first *Needs you* row is a local default branch holding commits origin's lacks for over 30 minutes, read from the branch, not session documents | shipped |

## Oversee one spec (2.62–)

Born from the overnight CRM run on `migration-reconciliation-rules` (2026-11-17): one overseer per spec, its lanes in parallel on one spec branch, one final PR. Spec: `docs/specs/oversee-one-spec/`.

| Version | Change | Status |
|---|---|---|
| 2.62.0 | **See the build order before any worker starts.** `ready <spec> --order` prints a spec's open phases in batches that can run side by side, its longest chain, its lanes (PR groups, ship-alone ones marked), groups that may need to ship alone, phases with no lane, same-files pairs and what waits on other specs; a `needs` cycle prints in place of the order. Underneath, `specLayout` and `branchOf` become the one answer to a group's branch, base and ship-alone, and the record's `specBranch` is read (never from `CLAUDE.md`). Read-only | shipped |
| 2.63.0 | **One overseer per spec, its lanes side by side.** `/spec oversee-crew <spec>` runs one spec from its own run file (`crew overseer|start|tick --spec`); the whole-board crew leaves an overseen spec alone, a run ends `finished` once nothing is left, and a plan change by anyone else tells the overseer. A machine-wide limit of 6 execute workers holds across overseers. `crew start --spec` turns spec-branch mode on in one record write and cuts `feat/<spec>`: each lane (PR group) gets its own tree cut from it and its own worker, a need on another lane waits for that lane's close-out, and `merge-back <spec> [--push]` merges the spec branch and main into a lane, gated, then lease-pushes it to `feat/<spec>`. Close-out proves a lane's work by the record's commit being in `feat/<spec>` (no more false "not pushed" or "Crew line missing": the Crew line falls back to the `[handoff]` commit), and prune removes lane trees `feat/<spec>` already holds | shipped |
| 2.64.0 | **Point an overseer at a spec and it ships it.** Once every lane phase is done the tick prints `PR moment: <spec> final PR`, and the babysitter of group `default` opens the one final PR from `feat/<spec>`, carries it in the spec's ship mode (`ship:`, else `pr.ship`, else hold for review: never a question), and lists each phase with its commits in *How to review*; its merge, by the babysitter or on GitHub, marks every lane merged and ends spec-branch mode. A ship-alone group PRs to main from its own tree. `oversee-crew.md` → *One spec* runs it end to end (order, lanes, ship-alone picks under *Say if wrong*, takeover), and a lane worker's brief names its spec branch and merge-back steps | shipped |

## Safe to close (2.69)

Born from "is it on main? can I close?", asked in 40+ sessions and true about half the time. Spec: `docs/specs/safe-to-close/`.

| Version | Change | Status |
|---|---|---|
| 2.69.0 | **Every session ends with one close sentence.** `spec.ts close-check <spec>` reads what this spec and this session still hold that isn't on its way to main and prints one of four sentences (safe, in a PR, on a branch whose PR opens later, or `Not yet: <the one thing>`); every mode that writes sends its docs (*Send to origin*) and ends with it. A docs conflict with main is no longer left for the next session: `spec.ts resolve-docs [<spec>] [--push]` resolves it in a throwaway tree at origin's tip and lease-pushes to main, up to 3 rounds. The plugin's first every-session hooks (`hooks/hooks.json`) record the spec docs a session writes and, at Stop, ask once to commit and push the ones not on a remote. A context-budget hook inside `/spec` says at 500K tokens to finish the unit and hand off, again from 700K. The doctor checks ledger rows against `superseded-by:`, and `parseJson` moves to `core/json.ts` | shipped |

## Cloud workers (2.104–)

A crew's workers can run in Claude's cloud as well as on this computer, only when asked for. Spec: `docs/specs/cloud-workers/`.

| Version | Change | Status |
|---|---|---|
| 2.104.0 | **Two more skills come with the plugin.** `proof-showcase` runs a change in the real app, screenshots each step, checks what the server received and publishes one page with a verdict per claim; without a browser tool it says so and marks what is on screen as not proven. `widen-then-cut` names the real change behind a fix, feature or redesign and how far it reaches, then cuts the plan back; its full loop uses `persona-council` and it stays out of a running `/spec` mode. Both work in Claude Code and Codex, so everyone with the plugin and every cloud session gets them | shipped |

## Adoption

No bulk backfill. The project ledger and spec relations fill in as specs go through
prep, execute and handoff: new codebase lessons get promoted, and new or resumed specs
declare their neighbors. Improve the plugin from what real use shows.
