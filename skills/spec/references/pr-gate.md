# PR gate

For [execute §10](../execute.md#10-the-pr-gate-not-a-phase) and [handoff §4](../handoff.md#4-signal-completion). A crew worker stops at its handoff. Reuse completed checks and decisions for the current group and head. Never repeat finish or a launch that already ran.

When every code phase of a PR group is done, opening its PR is gated by [pr-opening.md](writing.md#pr-openingmd-semantics). It is **not** a phase:

1. Run the **pre-PR checks** in `pr-opening.md`, scoped to the subprojects this PR touches. Reuse a pass from this phase when the code hasn't changed since. Run nothing the checks don't name: the project's gate decides how much testing is enough. Lines like `gate: landing` point at named blocks in `docs/specs/_playbook/gates.md`; `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts gates <spec-name>` expands the ones this spec references (`gates --name <gate…>` expands any named section). Without Bun, read those sections in `gates.md`.
2. Tick each check only when it actually passes; paste the failing output instead if it doesn't.
3. Leave the phases done / left out of **Spec state**; status and the board show them. When this session opens the PR (Draft or Merge now, or `gh pr create`), add one line `PR #<n> · <branch>` under Spec state, once: `pr status <spec>`, the board's FOCUS `merging` state and babysit's fallback read it. A joined spec needs no line: `pr open` records the PR on its PR document.
4. Use the current live `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts context status <spec>` result. Read **Standing ship mode**. It takes the spec's `ship:` from the upgraded board even if cleared, or from the file while it owns the field, then falls back to project `pr.ship`. Stop on unavailable status or uncertain ownership. Without Bun check [the authoritative plan](plan-changes.md) and project settings before deciding.
5. `auto` selects **Babysit it**, `hold-for-review` selects **Hold for review**. Start with `Ship mode <mode> (spec):` or `Ship mode <mode> (settings):`. Only when unset ask once in place of Next sessions. If `pr.merge` is unset, ask for the method in the same message before any merge.

## Ask and interpret the reply

Print `PR <group> is ready: phases <ids> (<spec>), <N> commits, pre-PR checks green.` Then print one numbered list in this order, including the descriptions below. Default to Draft first without settings.

| Settings | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| PRs ready | Babysit it | Draft | Merge now | Hold for review |
| PRs draft | Draft | Babysit it | Merge now | Hold for review |

- Babysit it   open it ready, wait for CI, fix what breaks, merge when green (<pr.merge method>)
- Draft        open as a draft and leave it there
- Merge now    open and merge without waiting for CI. This can deploy unchecked changes
- Hold for review   open it ready, get CI green, label it hold-for-review, then wait for your review

A number selects the action actually displayed at that position in the latest unanswered PR question for this group. A quoted list or an answer to a different question grants nothing. Act once by name. Never interpret a PR reply as a Next sessions choice.

## Actions

For either babysitter action complete [handoff](../handoff.md) through `finish` first. If already there, launch directly as the last act. Stop on a refusal. Inspect uncertain delivery without repeating the launch.

- **Babysit it** Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch babysit <spec> <group>`. Never launch first: a docs push from this tree after CI starts would cancel or skip the babysat run. Reply: `Babysitting PR <group> in <terminal and tab from the Launched: line>. You'll hear back once: merged, or what it needs from you.` A `launch: run this in a new terminal:` line goes to the user as is. The babysit session follows [babysit.md](../babysit.md).
- **Hold for review** Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts launch babysit <spec> <group> hold`. Reply: `Holding PR <group> for your review in <terminal and tab>. You'll hear back once: green and labelled, or what it needs from you.`
- **Draft** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts pr open <spec> <group> --draft`. Reply with its `PR:` line. Stop here. Never start a babysitter for Draft. Making it ready later requires a new decision.
- **Merge now** `pr open <spec> <group>`, then `pr merge <n> --now`. Reply: `Merged #<n> without CI · <method> · <sha>`.

Without Bun, open the PR off the feature branch with `gh pr create` (draft unless settings say `pr.draft: false`), never to `main`, its body opening with each phase's **Outcome** line; merge only on the user's word with `gh api -X PUT repos/{owner}/{repo}/pulls/<n>/merge -f merge_method=<method>` (`gh pr merge` fails in a worktree).

**Checking on a PR.** `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts pr status [<pr>|<spec> [<group>]]` (no argument: the current branch's PR) prints the `verdict:` line (`merged`, `closed`, `conflicting`, `draft`, `red`, `cancelled`, `waiting`, `green`, `none`, `unknown`; green needs one passed check, so a PR whose CI never ran reads `none`, and so does one where a check named in settings `checks.required` is missing or skipped), then every check by state, and for each failing job its tail, saved log and facts. To wait on CI, use babysit.md's background `pr wait`; never poll `gh` in a loop. Without Bun: `gh pr view <n> --json state,isDraft,mergeable,statusCheckRollup`, and for a failed job `gh api repos/{owner}/{repo}/actions/jobs/<job id>/logs`.

**After merging main into the branch**, when settings name `gates.after-merge-main` (`after merging main: gate <name>`), run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts gates --name <name>` and work through it before pushing.

**When the user says merge** outside the question, `pr merge <n>` merges with `pr.merge` pinned to the green head (refuses otherwise; `--now` skips the green check only on their word) and lands the merge line on main, or for a joined spec writes it on the PR document.

Without Bun, read `docs/specs/_playbook/settings.md` for these keys and `gates.md` for the named section. No settings file → draft first, no after-merge gate, ask for the merge method.

Never invent a "verification" or "open PR" phase to hold this — that's what `pr-opening.md` is for. A deliverable that turns out to need this PR merged or deployed is different: don't tick it, and don't hold the PR for it. Move it to a follow-up that waits for the release ([update.md](../update.md) → *New work*). A crew worker can't change the plan: hand off naming the task and what it needs, and the overseer moves it.
