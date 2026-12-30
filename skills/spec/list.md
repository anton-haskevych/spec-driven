# List Mode

## Overview

Show the requested board, lane, table or card list. Preserve the scope, filters and format, including JSON. Open the board page only on explicit request. Use a supplied result without running the query again.

Keep local requests local, including all warnings. Report the result or its unavailability and stop. Never retry a local read live or reconstruct it manually. Listing work starts no sessions.

## 1. Run the tool

Keep `--local` on every local query. For filters, see [List](references/tools/board.md#list) and [Board](references/tools/board.md#board). For a requested live view, see [Page](references/tools/board.md#page).

| The user asked for | Run |
|---|---|
| `/spec list` (nothing after it) | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list` — the board |
| One lane: `focus`, `ready`, `noCode` (setup, checks and questions), `blocked`, `in flight` / `flight`, `needs you` / `you` | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board <focus\|ready\|noCode\|blocked\|flight\|you>` — that lane, uncapped |
| "what am I on", "what am I working on" | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board --who me` |
| "what's Taras on", "what is Taras working on" | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board --who taras` |
| "my focus", "Taras's focus" | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board focus --who <me\|taras>` |
| `table`, `all`, or any other filter | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts list [table] [all] [<filter>]` — the table |
| "show unranked cards" | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts card list --unranked` — one row per card |
| "open the board page", "show me the page", "the page for c90" | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts page [<card-id>]` — the live page (*The page* below) |

**The board** reads `origin/<default>` as this computer last heard of it, while a look at GitHub starts behind it, plus every worktree's unmerged spec docs, so it is the same from any checkout or worktree (the current one is marked `◀ here`). Lanes: FOCUS first, when any spec has `focus:` (one row per focus spec under a MUST / SHOULD / COULD sub-header, numbered 1…n down the lane: progress, what is happening now — executing, ready, needs deploy, blocked, paused, or `merging #n` while a finished spec's linked PR is open — and who is on it, per person, me first: `<person>: <sessions> · <claims> · <PRs>`, from this repo's sessions on this machine, other machines' claims and the open PRs its `pr-opening.md` links, by author; an owner with nobody on the row shows as `— (<owner>)`; `other sessions:` lists this repo's other sessions; with the board on a session is placed by its claim, then its own document, and another machine's sessions show as `<mode> <phase> on <host> <age>`), in flight (phases ticked or half-done in a worktree), ready (code and interactive design, plus prep, create or review rows, ranked: focus specs first, in lane order and marked with their band, `must`; then overdue, priority, due, unblocks most, recently updated; ★ = shares no files with anything in flight; a phase whose need is ticked only in one worktree is ready `in <worktree>`; a spec only on a branch says `only on <branch>`; a stale spec is one `/spec review` row marked `⚠ stale: <text>`, and its FOCUS row shows `⚠ stale`), setup, checks and questions (`noCode`, including legacy no-code phases and named follow-ups after automatic closure), blocked (including merged work awaiting release), needs you (overdue work, a done phase another one waits to see deployed, a session idle 2+ days that still holds a live claim, a tree holding commits or edits no remote has after three quiet hours (`3 commits and 5 edited files not on origin`: from the sessions' own documents, so another machine's trees show too), first of all, a local default branch holding commits origin's lacks for over 30 minutes (`main has 4 commits not on origin … → push them`: spec docs a review, prep or spin-off committed and never published), with the board on a card whose required coverage is complete (`Card c87 can close: …`, verify the request before closing with evidence) and a done card whose covering phase is still open). The header says when origin couldn't be fetched. If the board can't be built (not a git repo, no origin), the tool prints the table and a `board unavailable: <reason>` line.

Show the app and current claim when available. “Last reported” describes a write. Only observed activity can show someone working now. Keep session warnings visible even on one lane. A row can share files and have a busy folder at the same time. “No known file overlap” with incomplete observations leaves parallel work unconfirmed.

**Not ranked** is one folded pile on the board, table and Plan page. It holds open cards with no priority, due date, customer promise, assignee or spec link. Doing cards stay visible. Open the pile on the page or use `spec.ts card list --unranked`. Card views sort an overdue card without priority alongside p1. Its stored priority stays empty. Spec and crew order stay the same.

**The table**

- **No filter** (`list table`) shows the top 30 open specs, visible cards and remaining open files. A linked card stays searchable even after prep. Keep warnings about coverage, changed files and imports that cannot be verified.
- **`<filter>`** keeps specs whose status, priority, area, domain or scope equals it, or whose name contains it. Cards match a tag, priority, number, title or original file slug. A filter searches the whole pile and shows every match.
- **`all`**: expands the pile and adds finished specs (`done`, `good-enough`, `abandoned`, or all required work complete). An abandoned spec's status reads `abandoned, superseded by <spec>` or `abandoned, dropped: <why>`.
- **Lifecycle filters**: `stale` keeps specs carrying `stale:`; `done`, `good-enough` or `abandoned` lists finished specs of that status without `all`. Both list specs only, no cards.
- **⚠ stale**: the Status cell reads `<status> ⚠ stale: <text>` and the summary counts them.
- Order: open before finished, then `p0` → `p3` → no priority, then the nearest due day, then the most recent status change or review (`updated:`; sessions don't bump it). A due day that has passed shows `⚠ overdue`.

**`--who`** answers what a person is working on. Bare `board --who <name|me>` opens with their section, across every spec and lane: `owns` (the specs whose `owner:` names them, with each one's state), `on now` (their live claims, on any machine), `PRs` (their open PRs), and for `me` this machine's `sessions` in this repo; `—` when a part is empty. `--local` shows `owns` only. The FOCUS lane below it keeps the focus rows they own or work on (`board focus --who` prints that lane alone). A name matches by prefix, so `taras` finds `Taras Korpach` and `taraskorpach`; someone whose git name and gh login share no prefix shows under two names, so say so if both appear. `--json` carries the section as `people`.

FOCUS and the table’s Progress column use the [status summary](status.md#5-render) without repeating the spec name. JSON keeps numeric progress and adds `left`. A lane filter with `--json` returns the whole board. A ready design needs an interactive session. Name the spec and phase to work on an item from `noCode`. Keep parked questions, owners and wait reasons visible.

**For another agent or skill**: `spec.ts board --json [--local]` is the board model (`{ board }`, or `{ board: null, error }`); `spec.ts list --json [<filter>]` includes the folded cards in `backlog`, with `stale`, `dropped` and `supersededBy` per spec when set. `--local` skips the fetch.

Print the tool's output exactly as given, code fence included. Don't recast it as bullets or another layout.

**The page.** After printing the board, when the project has the board on, end with one line: `Live page: say "open the board page" for Now, Plan and every card in a browser tab.` Offer it, never start it unasked. On the user's word run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts page [<card-id>]`: it starts a small server on 127.0.0.1 from the main checkout (or reuses the running one), opens the browser, and prints `page: <url> (started | already running | restarted on <version>)`; pass the line on. The link stays the same across restarts, so hand out `<url>#c<id>` for a card. The page shows the board, updates within seconds, greys out when its feed dies, and takes one input: an answer to a waiting question. Priority, due dates, tags and assignees are set by telling a session. A crew worker never runs it (a background session is refused). To read what the page shows, run `spec.ts page --json [<card-id>]`.

**Starting rows.** A reply about board rows follows SKILL.md → *Next sessions* step 3.

**Idle claims.** `claim idle 3d  <spec> · <phases> → switch to <session> or take it over` means a session on this machine still runs and holds those phases, but has done nothing for 2+ days (a forgotten tab). Busy sessions are never listed. It is not stale: nothing frees it on its own. Offer the two actions:
- "switch to it": name the tab (`<session>` is its title) so the user finishes or hands off there.
- "take it over": `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim take <spec> <phase> --take-over`, once per phase, only on the user's word. `claim release` can't help: it frees only the calling session's own claims.

## Focus

The team's focus set is a `focus: must | should | could` line in each focus spec's `CLAUDE.md` on the default branch. The bands are MoSCoW's:

- **must**: pick first.
- **should**: committed; pick when your must is done, blocked or in review.
- **could**: when there's room, e.g. a spare parallel session or while waiting on CI.
- No `focus:` line: not in focus, MoSCoW's "won't, this time".

Inside a band the board orders specs from their data: overdue first, then due date, then priority, then name. There is no rank: to put X ahead of Y in one band, give X a due date or a higher priority.

Change the set only when the user says so: every write lands on `origin/<default>` at once, one commit, for the whole team.

| The user says | Run |
|---|---|
| "focus on X", "add X to focus", "X is a should" | `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts focus add X <band>`; no band named → `should`, and say so |
| "move X to must", "X is a must now", "X can wait" (→ `could`) | `focus move X <band>`, or `focus add X <band>` when X isn't in focus |
| "bump X up", "push X down" | `focus move X` one band up or down (must ↔ should ↔ could) |
| "drop X from focus" | `focus drop X` |

A 2.37.0 number (`focus: 10`) shows under SHOULD and the doctor warns; `focus add X <band>` rewrites it and `focus drop X` removes it.

Print the tool's line. A refusal (`focus add: …`, `focus: push to main refused: …`) means nothing was written; pass it on. "X is Taras's" is not a focus write: run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts owner X taras` ("X is mine" → `owner X me`, "X is nobody's" → `owner X none`) and print its line. Owners are spec-level and set only on someone's word, never for the spec's creator; phases and cards carry none.

## 2. Without Bun

There is no board without Bun; print the table. Glob `docs/specs/*/CLAUDE.md` and `*/docs/specs/*/CLAUDE.md`, skipping folders that start with `_`. Read each file's frontmatter and its `progress.md` phase lines (for a board stub, use the [joined plan](references/plan-changes.md) and preserve any warning if unavailable), then read `docs/specs/_backlog/*.md`. Render the same two tables:

```
## Open specs (N)

| Spec | Status | Priority | Due | Area | Domain | Updated | Progress |
|------|--------|----------|-----|------|--------|---------|----------|

## Cards (N)

| Card | Priority | Due | Tags | Title |
|------|----------|-----|------|-------|
```

Missing values are `—`. `Updated` is the date only. `Progress` follows `status.md` by kind, with code first. Show `—` for no phases and `unavailable` for missing board evidence.

## 3. Edge cases

- **Nothing open and no cards**: print `No open specs or cards.`
- **A spec without frontmatter** (legacy): listed with `—` in its metadata cells.
