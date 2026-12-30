# Project rules and edit checks

## Playbook

`docs/specs/_playbook/` holds project-wide reusable pieces. `gates.md` has one `## <name>` section of `- [ ]` checks per build target, and `pr-opening.md` references them as `gate: <name>` (`spec.ts gates <spec>` expands the ones a spec's `pr-opening.md` references; `spec.ts gates --name <gate…>` expands named sections directly). An optional `archetypes.md` extends the plugin's phase shapes ([archetypes.md](../../archetypes.md)). An optional `settings.md` holds the project's loop rules in frontmatter: where spec docs live (`docs: main | branch`), PRs draft or ready, merge method, the default ship mode for specs without `ship:` (`pr.ship`), whether specs may join the board's shared record (`board.record: on | off`, read from the default branch), what shows that a machine in Claude's cloud can build the project (`cloud.ready`: a file of the project, without which `crew launch … --cloud` is refused), external checks (`checks.external`: globs of checks that never block), required checks (`checks.required`: exact names, as GitHub shows them, that must have passed before a PR is green; one that is missing or skipped keeps it from green and `pr wait` names it), infra signatures (`checks.infra-signatures`: plain text, not `*` patterns, that the project's own tests print when a service they need is down; a failed job whose log holds one anywhere reads `infra: yes` even beside a real test failure, and `pr rerun` re-runs it up to the attempt cap), the crew's standing go (`crew:` workers, babysitters, and the gate kinds a worker passes itself, `self-approve`), and the `gates.md` sections to run on each commit (`gates.per-commit`), after merging main and in a fresh worktree. Packs show them as a `Settings:` line; `spec.ts settings` prints them for modes without a pack. PRs default to draft.

With `origin`, omitting `board.record` selects the board and docs on main, even with file plans. Explicit `on` also defaults docs to main. Explicit `off` keeps plans in files and defaults docs to the branch unless set to main. Explicit `docs: branch` overrides `on`. The doctor explains either opt-out. Without `origin` the board is off. Losing connectivity leaves the selected home unchanged. Older plugin versions may still write file plans until updated.

## Tag playbooks

Any other `docs/specs/_playbook/<name>.md` whose frontmatter has `match:` is the project's rules for one kind of work, e.g. `match: { domain: [growth] }`. A spec gets it when every field in `match:` hits one of the values in its `CLAUDE.md` (any taxonomy field: `domain`, `area`, `scope`, tags); a phase can also name one with `playbook: <name>`. The resume and execute packs inject matching playbooks automatically; prep, create and review run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts playbooks <name>`. Treat a playbook as house rules for that spec, ranked above the plugin's defaults. Keep each under 60 lines and point to a skill for depth; the doctor checks `match:` values against `.claude/taxonomy.md`.

## Spec-file check (hook)

Registered by the [main skill](../../SKILL.md) frontmatter (hook commands address scripts through `$CLAUDE_PLUGIN_ROOT`; `${CLAUDE_SKILL_DIR}` is empty inside hooks), so it exists only in sessions where `/spec` was invoked. After every Write or Edit to a spec's `CLAUDE.md` or a ledger entry, it validates the frontmatter. If the check fails, the result comes back as blocking feedback: fix the file before continuing.

## Unsaved spec docs

The plugin records spec documents edited with Write, Edit, MultiEdit and NotebookEdit. The Claude Stop hook defers during active background shell, review and workflow tasks. Otherwise it warns once per checkout until the recorded paths are clean and published. A failed check still counts as unresolved. Shell edits may be unrecorded. At handoff check all your work, commit it and let `finish` send it. A reminder grants no permission to commit or publish.

## Lesson recall (hook) and `lessons` commands

See [Project ledger](../ledger.md#project-ledger). The hook adds matching codebase lessons before code edits. `lessons similar|add|recall` back the project-ledger write path.

## Doctor

`bun ${CLAUDE_SKILL_DIR}/tools/spec.ts doctor <name>` checks one spec for drift: frontmatter against the taxonomy, ledger entries against `ledger/INDEX.md`, phase boxes in `progress.md` against their phase entries, and stale in-flight notes (`in-flight/*.md` and a legacy `in-flight.md`). For a joined spec it checks the record instead of `progress.md`: a phase document that doesn't read (error), a phase file missing in this tree, and boxes left in a phase file after the tidy (warnings). Handoff runs it before committing. Fix every `error` line; fix `warning` lines that this session caused.

## Check edited files together

During ordinary prep and create, collect the files written for each named spec. Before saving an edit set, run one `doctor <name> --file CLAUDE.md --file phases/phase-1.md` with one selector per changed file, including research. Paths start at the spec folder. Ones from the project root work too. Use the normal host entry even when hooks are silent. Check every result, correct errors and rerun the set in a fresh command. Before the first commit of a new plan in files also resolve every warning about [requested deliverables](../layout.md#requested-deliverables): nothing else stops a plan that lost one. For a move use the destination. After a move or deletion check references and run the full named doctor. Keep existing full checks and restricted workflows.
