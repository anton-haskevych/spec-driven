---
name: spec
description: Run pre-spec reconnaissance (prep), load an existing spec to resume work, execute the next chunk, update progress after implementation, review with the collegium panel, or create a new one. Also captures cards and lists what's open by priority. Use when starting a session around a feature, when the user mentions a spec by name, when asked to prep, scope, or review/critique a spec, after completing implementation work, when the user says "idea:", "add to the backlog" or "jot this down for later", or asks what's open, what's next or what matters most.
argument-hint: "prep|create|resume|execute|review|update|handoff|status|list|card|idea|babysit|oversee-crew [spec-name]"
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
- [Planning](native-entry.md#ordinary-planning) for card capture, prep or create in this conversation.
- [Daily work](native-entry.md#ordinary-daily-work) for other modes and bare spec names.

Follow the selected mode and pack. Skip Claude interpolation and no-Bun fallbacks. All hosts follow [capabilities.md](capabilities.md). Stop on refusal except for the overseer's [documented crew recovery](oversee-crew.md#crew-recovery).

!`bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" context - 2>/dev/null <<'SPEC_ARGS'
$ARGUMENTS
SPEC_ARGS
true`

!`cat ${CLAUDE_SKILL_DIR}/taxonomy.md`

!`cat .claude/taxonomy.md 2>/dev/null || echo "No project taxonomy found — use free-form area/domain values."`

**Claude commands.** Keep using the loaded main skill's `bun "${CLAUDE_SKILL_DIR}/tools/spec.ts"` with separate arguments. Never switch packages mid-request or rely on a global `spec` executable.

**Installation check.** For `--check-hosts` alone, show the report from the context command above and stop. If it is missing, run `bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" context --check-hosts` once to display the result or refusal. Do not enter a spec, synchronize, register a session or change settings.

**Published status on Claude.** For `status <spec> [phase] --published`, return the published table above with its origin branch, commit and warnings, then stop. If the table is absent, run `bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" context status <spec> [phase] --published` with the requested name and optional phase so the user can see any refusal. Stop after that result. Skip ordinary context, local prerequisites, registration and synchronization for this read.

**Local progress on Claude.** For `status <spec> [phase] --local` or `list … --local`, show the result above with its warnings and stop. Report any refusal, missing result or `Status unavailable` line as unavailable. Never fetch, reconstruct a frozen plan from files or retry live. A status refusal also ends an ordinary live request.

**Writer protection.** If the initial context or any later command reports `writer protection:`, stop before edits, launches, claim changes or cleanup. Report the refusal. When it says that this session runs an older plugin, ask the user to restart the session and then load `/spec` again: a resumed chat goes on with the old plugin until it does. Preserve the checkout and claims. Do not fall back to manual steps or another dispatcher.

**If `$ARGUMENTS` names no spec:** the conversation comes first. A spec this conversation already resumed or executed is the spec, even when a pack above names another; re-run `spec.ts context <mode> <name>` for it. Otherwise use the `<spec-pack>` above when there is one; its `spec=` is the resolved spec. `inferred="true"` means the tool picked it from this tree: a claim taken here (with its phase), else the one spec the branch's changed files belong to. Say which spec you are working on in one line and carry on. If instead a line says the changed files belong to several specs, ask which one. If it says nothing in this tree points at a spec, `execute` takes the board's top ready row, runs it and says so (execute.md §0.2); other modes infer the feature name from the conversation, propose a kebab-case slug and ask the user to confirm before proceeding.

## Sub-command parse

**Sub-command set:** `prep`, `create`, `resume`, `execute`, `review`, `update`, `handoff`, `status`, `list`, `card`, `idea`, `babysit`, `oversee-crew`.

With Bun, `spec.ts context` applies these rules and a pack's `spec=` wins. Without a pack, check for an explicit sub-command before inferring the feature. Split `$ARGUMENTS` on whitespace and strip trailing `.,;:!?` from each token. Match case-insensitively. Use the first token if it names a sub-command, otherwise the last if it does. If neither matches, follow *Routing*. Remove the matched token. The first remaining token is `feature`, the rest a **chunk hint** (`/spec execute my-feature phase 3a` and `/spec my-feature phase 3a execute` both pass `phase 3a`).

**Chunk reference in the feature slot.** If the first remaining token is a whole chunk reference — `next`, `continue` (the phase somebody left), a phase id (`3`, `7ab`, `9.10`), `phase<id>` or `phase-<id>`, or `phase` followed by another token — and no spec has that name, all remaining tokens form the hint and `feature` is empty (`/spec execute phase15` → hint `phase15`). A spec that really exists by that name (`2fa`, `next`) stays the feature; `phase2-rollout` is a name, not a reference.

If `feature` is empty after extraction, resolve it as in the no-spec rule above. **Exceptions:** for `list`, the remaining text is an optional filter; do not infer from context. For `card` or `idea`, use the remaining original text as the card request. Preserve punctuation and spacing. `oversee-crew` takes an optional spec, only when named: never infer one.

**Dispatch:** Follow the procedure in the answer above. A finished report, refusal or stop there ends the request first, subject to the same overseer exception. Only when the answer has neither, open the file in the table and follow it whole. A procedure grants no authority.

| Token | Action |
|-------|--------|
| `prep` | [prep.md](prep.md). Pre-spec reconnaissance: align on the real change, scaffold the folder + `product-brief.md`, then fan out recon waves into `research/`. Hands off to `create`. |
| `create` | If `docs/specs/<feature>/` already exists **as a full spec** (has `progress.md`), refuse with: `Spec '<feature>' already exists at docs/specs/<feature>/. Use /spec <feature> to resume, or remove the folder first.` If it exists in **prep stage** (only `product-brief.md`/`research/`, no `progress.md`), or not at all, follow [create.md](create.md). It uses the prep output when there is one. |
| `resume` | [resume.md](resume.md) |
| `execute` | [execute.md](execute.md). Direct entry confirms the requested work and skips Stage A. Respect the limits of a verified assignment. |
| `review` | [review.md](review.md) |
| `update` | [update.md](update.md) |
| `handoff` | [handoff.md](handoff.md) |
| `status` | A table above is final. Otherwise [status.md](status.md). |
| `list` | [list.md](list.md). The feature name is optional — when omitted, list open specs and cards; when present, treat it as a filter. |
| `card` | [card.md](card.md), to capture a card or act on an explicit request to change one. |
| `idea` | The same [card.md](card.md). |
| `babysit` | [babysit.md](babysit.md). `rest` is `<spec> <group> [hold]`: carries that PR group's PR to merged, or with `hold` to green and held for review. Launched by execute's PR gate (`launch babysit`); the user doesn't type it. |
| `oversee-crew` | Run the briefing that the answer above names and follow the procedure it brings, from [oversee-crew.md](oversee-crew.md). Turns this session into an overseer that keeps background workers busy and writes no code: on the board's ready work, or with `<spec>` on that spec alone (several such overseers can run at once, one per spec). |

`resume`, `execute`, `review`, `update`, `handoff`, `status`, and `babysit` each start by running *Preconditions* (below). `prep`, `create`, `list`, `card`, `idea` and `oversee-crew` carry their own checks.

After dispatching, **stop**. Do not also evaluate the routing section below.

## Changing modes in this chat

Keep the original arguments, phase, hold, revision, user decisions, role and limits, and every input this chat already has. Then get the destination's procedure in one of two ways. Never repeat a request, registration, claim or approval just to get instructions.

- **Read its guide whole**, unless all of it is still in view here. Beside its own file prep needs [Send to origin](references/send.md), create the [phase rules](references/phases.md) and Send to origin, update Send to origin. Handoff names what it takes from update.
- **Enter it once** when it needs what only its entry gives: work on a phase (its pack and the steps for its kind of work), a PR, a crew, an independent review, and in Codex the lists that [its page](native-entry.md#changing-modes) names. Enter with the resolved job, for example `execute <spec> <phase>`. For an automatic pick use `execute <spec>`, because its pack chooses the phase. In Codex send it as the request. In Claude paste it into the context command at the top of this skill, `spec.ts context -`, which reads it from standard input.

When you don't know the destination yet, settle that first ([Routing](#routing)). Open no guide on a guess.

For review, check authorship first. An author follows [Sending a review](#sending-a-review) and stops. An independent lead needs the whole procedure and its *Reviewers* list before registration or delegation. Without them enter `review <spec>` once. Reviewers that another mode listed don't count.

## Session lifecycle

One session works one spec, usually one chunk. A fresh `/spec resume <name>` or `/spec execute <name>` binds it by explicit name, then conversation, then this tree's claim or the sole spec its changes belong to (`inferred="true"`). Never infer from the branch name. Work until execute's stopping rule, then close with `/spec handoff`. Start the next chunk in a new session.

**A session that handed off may stay open** as the user's own tab: it answers questions, reads the board and launches the next phase, even into its own tree (an idle session with no claim doesn't hold it). Before it writes in a tree again (commit, merge main, push, edit a file), it runs `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim list`. If another live session holds a claim on that tree, it doesn't write: it tells the user which session holds it and offers to ask that session through `SendMessage`.

**The overseer** ([oversee-crew.md](oversee-crew.md)) supervises the board or one named spec. It delegates code and PRs and skips ordinary phase handoff. Follow [pause, resume and rotation](oversee-crew.md#6-pause-resume-rotate) for a fresh chat, a context warning, a summary or an explicit crew handoff.

**Prep and create are one session.** The session that preps a spec writes it too (prep.md → *Lock and hand off*), however large its context: never launch, offer or suggest that spec's `create` in another session. Split them only when the user asks for it in so many words, and even then ask once first: *"Do you want me to really do the create separately from this session's context?"*

**A spec the user asks for is prepped and written here.** "Make / create / prep a spec for X" is a request to this session, not a spin-off. Only a spec this session finds on its own while working another one is spun off ([Spin-off](references/spin-off.md)): it writes the `seed.md`, links the dependency and launches a fresh session, which preps and writes that spec itself; this session stays on its spec.

Compaction is not part of the flow. If the conversation does get compacted, treat it as a stop signal and hand off at the next clean boundary. An overseer rotates then, and a hook tells it so.

**Context budget (hook).** Registered by this skill's frontmatter, it reads the session's context size from its transcript after every step. At 500K tokens it says once, in a line starting `spec-driven context:`, to finish the unit and hand off; from 700K it says so again at the first step and every 8th after. That line is a stop signal (execute.md §8). An overseer gets another one, at 650K tokens or 32K before the end of a smaller window, that tells it to rotate (oversee-crew.md §6). A chat that moved its crew gets none. A session already handing off carries on, and a prep or create session writes the spec here: context size is never a reason to move create to another session. Subagents never see it. A resumed session (`--resume`, or `claude attach` on one that ended) has no frontmatter hooks until `/spec` runs again in it. An overseer hears it there with its next prompt.

Worktrees change nothing here. Execute §1 puts the session in its spec PR group's tree ([Trees](references/tools/worktrees.md#trees)), so a spec with several PR groups has several trees. Every project path in this skill is relative to the session's working directory.

## Tools

Agents run the Bun scripts in `${CLAUDE_SKILL_DIR}/tools/`. The user never runs them. Use the loaded package and the host entry above. Where the mode permits a fallback without Bun or skill hooks, do the check from files. Read the last line even on exit zero. Stop on refusal except for [crew recovery](oversee-crew.md#crew-recovery) by the overseer.

Use the supplied context pack for the reads it covers. A completed status needs no lookup. Treat `spec-driven news:` as facts and reread a changed phase before proceeding. Matching project playbooks take precedence over plugin defaults within the host’s limits.

Fix blocking edit feedback before continuing. During prep and create check every changed spec file together with `doctor <name> --file …` before saving, even when hooks are silent. A reminder grants no permission to commit or publish. Report any finished folder that stays and why. Remove a retained folder only with the user’s permission for that exact folder.

Of a reference, read only the section for the operation you need. Follow links relative to the guide that contains them. Keep project paths relative to the working directory.

With `origin`, the board is on by default and docs live on main, even with existing settings or file plans. The default branch’s playbook settings govern board writes. Explicit `board.record: off` or `docs: branch` keeps the board off. Without `origin`, plans stay in files.

Use the board for joined plans. Keep contact details out of cards and quotes. Using `--take-over`, opening the board page and changing focus, owner or ship mode require the user’s word. Keep release and publication decisions with the selected mode.

- **Session activity** · [Sessions](references/tools/sessions.md#sessions) · [Context pack (at load)](references/tools/sessions.md#context-pack-at-load) · [News (hook)](references/tools/sessions.md#news-hook)
- **Worktrees and ownership** · [Trees](references/tools/worktrees.md#trees) · [Claims](references/tools/worktrees.md#claims) · [Unsaved work](references/tools/worktrees.md#unsaved-work)
- **Plans and progress** · [Join](references/tools/plans.md#join) · [Spec-file writers](references/tools/plans.md#spec-file-writers) · [Record](references/tools/plans.md#record) · [Spec fields on the board](references/tools/plans.md#spec-fields-on-the-board) · [Questions](references/tools/plans.md#questions)
- **Board views and changes** · [List](references/tools/board.md#list) · [Board](references/tools/board.md#board) · [Page](references/tools/board.md#page) · [Cards](references/tools/board.md#cards) · [Focus](references/tools/board.md#focus) · [Ship](references/tools/board.md#ship) · [Owner](references/tools/board.md#owner) · [Spec status](references/tools/board.md#spec-status)
- **Publication and closing** · [Remote](references/tools/publication.md#remote) · [Finish](references/tools/publication.md#finish)
- **Project rules and edit checks** · [Playbook](references/tools/checks.md#playbook) · [Tag playbooks](references/tools/checks.md#tag-playbooks) · [Spec-file check (hook)](references/tools/checks.md#spec-file-check-hook) · [Unsaved spec docs](references/tools/checks.md#unsaved-spec-docs) · [Lesson recall (hook) and `lessons` commands](references/tools/checks.md#lesson-recall-hook-and-lessons-commands) · [Doctor](references/tools/checks.md#doctor) · [Check edited files together](references/tools/checks.md#check-edited-files-together)
- **Launching and supervising sessions** · [Launch](references/tools/crew.md#launch) · [Crew](references/tools/crew.md#crew)

## Send to origin

Before sending or resolving a conflict, follow [publication and recovery](references/send.md) at the step the mode names. Commit only the files in scope. Keep journals local. Never force, bypass checks, repeat a plan application or retry an uncertain send blindly. Preserve the original attempt. Stop on refusal under [capabilities](capabilities.md).

## Plan changes

Give each phase exactly one [work kind](references/phases.md#work-kinds). Separate different results before writing tasks. Before a plan edit or manual board read, open [plan changes and sources](references/plan-changes.md). Use [revision](references/plan-changes.md#revise-existing-work-together) for agreed reorganizations. Use the readiness line from the plan view or revision preview to explain what could start. A preview never grants approval. Never recreate an existing plan with `plan apply`.

Join before individual phase changes in execute, review, update or handoff. Revisions preserve each plan’s original home. Read live progress with `context status <spec>` or `context execute <spec> <phase>`. Keep joined progress, questions and handoffs on the board, even when origin is unavailable. Use the phase writers and report their actual result. Preserve all gate and evidence requirements. Only a file plan can be changed by hand without Bun.

### Old plans

With the board on and docs on main, the first project change starts a background check. Later changes can start another after an hour. It moves eligible open plans and gives uncovered open specs a card, including prep, plans that stay in files and previously joined specs. It then adds frozen-list banners together on the default branch. The next human pack or list reports moves, pending banners and skips once. Use the board as soon as the record is confirmed, even while its banner is pending.

Leave [inline and mixed plans](legacy-layout.md) intact when a join cannot account for every obligation. Respect deliberate exports until an explicit rejoin. Never rebuild a missing board record from a frozen list or stub.

## Routing

For a bare name, use the conversation and folder to choose the mode, then follow [Changing modes in this chat](#changing-modes-in-this-chat). A provisional resume pack cannot decide intent.

At `docs/specs/$ARGUMENTS/`, follow [create.md](create.md) for a missing folder and [prep.md](prep.md) to resume reconnaissance without `progress.md`. When the index exists, including a board stub, use the conversation.

- User mentions "handoff", "hand off", "wrap up", "pass to next agent", or "closing session" → [handoff.md](handoff.md)
- User mentions "review", "critique", "evaluate", "collegium", or asks for agents to review the spec → [review.md](review.md)
- User just finished implementation, mentions updating/checking off items, or says "update" → [update.md](update.md)
- Otherwise (session start, wants to work on it, mentions it by name) → [resume.md](resume.md)

## Preconditions

For an existing spec resolve `docs/specs/<name>/` and check in order. Prep folders also lack a ledger.

1. **Missing folder** → print `Spec '<name>' not found at docs/specs/<name>/.` and stop. Never offer to create — that is `create`'s job.
2. **Prep stage** (folder exists, no `progress.md` — only `seed.md` / `product-brief.md` / `research/`) → the spec body isn't written yet. Take the mode's prep-stage action from the table and stop.
3. **Legacy layout** (has `progress.md` and either lacks `ledger/INDEX.md` or still has inline work) → read [legacy-layout.md](legacy-layout.md) and apply the section for this mode wherever the mode file targets files the spec doesn't have.
4. Otherwise → current layout; continue with the mode.

| Mode | Prep-stage action |
|---|---|
| `resume`, `execute` | Follow [Changing modes in this chat](#changing-modes-in-this-chat) into [prep.md](prep.md) — it resumes reconnaissance where it left off. |
| `status` | Print `Spec '<name>' is in prep — no phases yet. See product-brief.md. Run /spec prep <name> to continue recon, or /spec create <name> to write the spec.` |
| `update`, `handoff`, `review`, `babysit` | Print `Spec '<name>' is in prep — nothing to <update \| hand off \| review \| babysit> yet. Run /spec prep <name> to continue recon, or /spec create <name> to write the spec.` |

## Next-chunk rule

For automatic `resume` suggestions and `execute` picks, use the pack. Without Bun apply the same rule by hand.
1. **Ready set** = every open phase whose edges are satisfied ([Phase edges](references/phases.md#phase-edges)): each `needs` phase is ticked, each `needs-merged` phase is proven merged on the default branch, each `needs-deployed` phase is ticked and marked deployed, and no `same-files-as` sibling is in progress or ahead of it in `progress.md` order. Rank design and code first. Within each group put work already begun first. For undeclared edges use the implicit predecessors in the linked rules.
   Writable board refresh marks finished code live after every merge’s release is proven and closes eligible finished specs. A matching deploy gate proves one PR. Manual paths wait for a person ([update](update.md)).
2. **Active phase** = the first ready design or code phase that nobody else has claimed here or elsewhere ([Claims](references/tools/worktrees.md#claims)). The packs name the claimed phases they skip. The rest of the set are phases that can run in parallel, for example in another worktree and session.
3. **Next chunk** = the first contiguous run of `- [ ]` lines under the same heading in that phase's entry, capped at 5 items. If the unchecked items span sub-headings or are split by checked items, take the first contiguous run.
4. **No available design or code** → list other ready phases and what each waiting phase needs, including the reason. Stop. Any kind can be requested by name.
5. **No unchecked phase left** → there is no chunk; the next step is the PR gate in `pr-opening.md`.

## Next sessions

Apply [workflow capabilities](capabilities.md) first. A direct execute launch or a reply to the latest Next sessions menu settles the launch choice. Preserve the exact reply, including a pasted row and any host override. Never ask the user to confirm it again or copy a check code. Report each start, refusal, deferred tree and uncertain delivery separately. For an uncertain row look at the terminal first, because the tab may be there. Never repeat a send to find out whether it worked. A launch grants no publication or ship rights.

Handoff, review and create end with this block, and so does any answer to "what's next". The user never types a `/spec` line. The PR question (execute.md §10) and these rows never share a message: when a handoff asks it, the rows wait until the answer is handled.

1. **Read the board:** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts board ready --for me --keep <this session's spec> --json` (handoff runs it after *Commit*, so its fetch never races the push). Its ready lane holds only your specs, unowned ones and this session's own spec ([Priority, due dates and owners](references/layout.md#priority-due-dates-and-owners)); `who.unknown` means git has no user.name and the lane is everyone's. Don't re-derive lanes. Each ready row carries `spec`, `phase` (execute rows only), `title`, `next` (`prep`, `create`, `review` or `execute`), `target` (`{ workspace }` or `{ newWorktree }`), and `treeBusy` when another session works in its tree.
2. **Print up to 3 numbered rows** from the ready lane, then the board's `Needs you:` items, one line each, then the reply line:
   ```
   Next sessions:
   1. <spec> <phase, or the next sub-command> — <title> · <tree: workspace name, or new <folder>>
   2. …
   Needs you: <item>; <item>
   Reply with row numbers to launch.
   ```
   On `who.unknown`, print `Can't tell who you are (no git user.name): showing everyone's work, owners marked.` above the rows. The rows this session itself recommends come first: create puts its own spec's `review` row at 1, a review of spec X puts X's first ready phase at 1, and a handoff puts its own spec's next ready phase at 1. A prep session never lists its own spec's `create` row: create runs here. A spec with phases that nobody has reviewed or started comes as one `review` row; its execute rows come first only when the user says to skip the review. Mark a row whose tree is busy with its `treeBusy` text, not as startable.
3. **The reply.** Row numbers (`1`, `1 3`), `start 1 and 2`, `go` or `yes` (= row 1), or a pasted row launch those rows. For a review follow [Sending a review](#sending-a-review) once. For each other row run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch <row.next> <spec> [<phase>]` with the phase only for `execute` (launch places the tree first, *Tools* → Trees). A number answers the most recent numbered list this session printed, and it launches only when that list is *Next sessions*: for a PR question use the action shown at that number. With no *Next sessions* block in view, print it again and wait; never launch straight from the board. Rows that share a tree launch once; the others wait and come back in that session's handoff. Report a refusal (busy tree, held claim) as is; don't retry it. Pass on each `Launched:` line, and a `launch: run this in a new terminal:` line unchanged.

Without Bun, skip the block.

### Sending a review

A review row chosen from Next sessions or a direct request to the plan's author authorizes one independent review. The sender stays out of the panel, including when delivery fails. A launch receipt establishes only that the chat opened. A start that waits for publication opens by itself once the plan is published, so report it as waiting and send nothing more.

- **Codex** follows [the native sender instructions](native-entry.md#sending-a-review). Relay the lead's actual result, including missing reports, board discrepancies and publication status. Leave unobserved work unconfirmed.
- **Claude Code** runs `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch review <spec>` without forwarding flags. Pass on the actual launch line and stop there for that row. Never claim guidance was forwarded. Inspect the original tab on uncertain delivery.

## Reports

Open execute's end-of-chunk report, handoff, standalone update and review with three lines before the mode's own block.

- **Impact:** Start with the first sentence of each affected phase's **Outcome** from the pack. Include measured changes (`14 min → 5 min`). Say "nothing you'd notice yet" when true. Omit file names.
- **On merge:** Say what changes for whom and what it unlocks.
- **Left:** Use the status summary by kind, code first. Separate work awaiting merge or release. Name open phases and upcoming PRs from `spec.ts ready <name>`.
- Gloss every internal label the first time a report uses it: `PR C2 (the second of three PRs for the lock work)`, `phase 12 (the speed-up)`.

A handoff prints the header once; the update flow it runs skips its own. Resume and status don't print it (no work was done; status is tool-rendered), and babysit's final report keeps its shape.

**The close sentence** ends every report of work done, right after the mode's own block and before *Next sessions* or execute.md §10's question. A handoff and a babysitter get it from `finish`. Every other mode runs, after the send (*Send to origin*), `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <name>` (`--also <path>` for each backlog file or project lesson the mode wrote) and print its last line as is, with the `Also here:` line above it when there is one; never phrase a close yourself. Each `Open:` line above it names something still open and what settles it. Do all that are yours to do (commit, send, a note, the status), run close-check again and print the new sentence. Otherwise print it as is. Crew workers report the actual handoff and omit the close sentence. Babysit's final message keeps its shape and ends with the sentence.

## Say if wrong

One rule for every mode: when to decide and when to ask.

- **Decide, then list it.** A choice with a sound answer that stays inside the work and can be undone: a mechanism where either option meets every concern, a name, where a file splits, which of two equivalent tools to use. Make it, then list it under `Say if wrong:` in the next report, all on one line: `Say if wrong: in-flight notes per phase file, not sections (git test showed sections conflict) · lessons as one-line pointers`.
- **Ask.** The answer changes what the work is (a deliverable cut or added, the phase Goal or Outcome), moves scope between specs or reorders another spec's phases, deletes or migrates data, changes an external contract, or two sound positions genuinely contradict. Give your recommendation with each. Having a recommendation never turns a fork into a default.

Always asked, whatever the recommendation: the prep brief stop, review's forks, claim take-over, opening a PR (execute.md §10's question, unless the spec's `ship:` or settings `pr.ship` answers it) and the merge method when `pr.merge` is unset, merging, manual deploy confirmation, create's phasing gate, tasks only a person can do, and preflight's and the persona council's *Forks for you*. A crew worker parks the phase on them instead of asking (`phase park`, execute.md → *Crew worker*).

## Spec layout and writing

Read only the section for the work at hand. Resolve references from the loaded package.

- Before scaffolding a spec or changing its structure, check the [layout](references/layout.md), [edges and approvals](references/phases.md#phase-edges) or [relations and lifecycle](references/layout.md#relations-between-specs). Use [templates](references/templates.md) only at create's writing step.
- Before writing a lesson, use [ledger formats and scope](references/ledger.md) or [project lessons](references/ledger.md#write-path). Supersede outdated entries and keep their history.
- For pending work, follow [handoff notes](references/writing.md#in-flight-semantics). Keep progress a thin index. Put checks in [PR opening](references/writing.md#pr-openingmd-semantics).
- For [reviews and research](references/writing.md#reviews-and-research-semantics), write immutable dated snapshots. Never edit or delete one.

## Shared conventions

- **Lifecycle:** `prep` (folder + brief + recon; a spun-off spec starts from `seed.md`) → `draft` (spec written) → `active` (implementing) → `done`/`good-enough`. Prep is optional but recommended for non-trivial specs; `create` can run cold.
- **Stage vs. status:** the stage is read from the files (no `progress.md` = prep; no ticked box yet = draft). The `status:` field only ever holds a value the project allows. When a project taxonomy (`.claude/taxonomy.md`) lists `status` values, use only those: write the stage name when it is listed, otherwise `active` until the spec is `done` or `good-enough`.
- **Timestamps:** never write by hand. `bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh <spec-name>` bumps `updated:` in the spec's `CLAUDE.md`, on a status change or a review or prep rewrite only; never per session, since parallel sessions collided on that line; `bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh --now` prints the canonical timestamp for any other field (ledger `created:`, stub frontmatter).
- **Taxonomy values:** use the controlled vocabulary injected at the top of this file.
- **Spec location:** `docs/specs/<name>/`
- **Style:** direct, opinionated, no filler. Use "we" for decisions, "they" for users.
