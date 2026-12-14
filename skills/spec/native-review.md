# Independent local review

These steps require a candidate that explicitly binds the independent review transport. The public entry leaves it disconnected. Never work around a refusal. Use [native entry](native-entry.md#local-review), [capabilities](capabilities.md) and the canonical [review](review.md). These local limits apply to every shared step, suggestion and retry.

## Private review receiver

Use the reserved `planning-request.ts --receiver` command when the handoff provides it. Keep the author idle. Read the original files and verified reports. Preserve the council-first order and all five specialist assignments. Replay actual batches with their original capacities and task names. Wait for `verify-council` and then `synthesize`. Recover a missing report in place. Never replace a seat.

Pause only at a genuine fork. Offer concrete alternatives as “Round up or round down?” and give the recommendation after the question. Prefix each rethink with the specialist role and “ — ”. Present the question verbatim. Record the user's words, including explicit delegation or deferral. Replay prior inputs and wait for verified decision rows. Use an empty list when there are no forks.

Follow §§5–7 of review.md through the receiver. Submit one new dated report with all five credits and verified decisions. Include complete changed files in `commit.edits` in path order. Preserve frontmatter, outcomes and tasks in existing design, technical, code map, PR and phase prose. Add new ledger entries with appended index rows. Include a decision entry for each fork. Preserve deferred work. Keep unsupported changes pending. Never edit files manually, implement, change a board or widen the request.

Only `committed` verifies the local result. After interrupted acknowledgment repeat the identical draft against the original reservation. Preserve uncertain work and locks. Local reviews stop here. For a published file plan with an explicit scoped review request, follow the delivery and readback steps in the private command help. Older findings-only receipts retain their original limits.

## Independent roots

- **Outgoing root.** An explicit review request permits one fresh root for the named spec. Finish delegates. Check a clean committed file plan, the original checkout and candidate. Use `--request "review <slug>" --continue-at <full-HEAD-commit-id>` with the original checkout and candidate options. The alias takes the slug alone. No phase, command tail or confirmation flag. Report the acknowledgement and stop. Never run the panel here. After a lost response, repeating the exact request only inspects its reservation. Preserve uncertainty and the checkout. Never switch releases, clear a receipt or use a substitute.
- **Reserved reviewer.** Check clean HEAD, cwd and the actual installed revision. Use the supplied `review <slug>` request and canonical main skill. A successful bootstrap verifies the new root, original first turn, idle or unloaded predecessor, exclusive checkout and file plan. Keep these options for all follow-ups. Stop on refusal. If the outgoing session is still reporting, wait until idle before retrying in this same root. No new root or copied conversation.
- **Local scope.** Skip sync, registration, join, board and phase commands, remote writes, launch, close-check and Next sessions. No raw spec CLI. Keep progress and implementation untouched. Record proposed plan operations that require unavailable tools as pending. Never claim an unapplied correction. Limit edits to the new review, ledger Markdown, CLAUDE.md, design.md, technical.md, code-map.md, pr-opening.md and existing phase prose. Preserve brief, seed, research, earlier reviews, phase metadata, tasks, outcomes and progress. Leave any other changes pending. Follow explicit lesson recall and doctor before and after edits.

## Native delegation

Use independent built-in agents with `fork_turns="none"` and the configured model and permissions. Supply the exact cwd, read-only scope, required paths and each agent's own assignment. In the native delegate list, a project `.codex/agents/<name>.toml` takes precedence over `.claude/agents/<name>.md`, then the candidate's `agents/<name>.md`. Ask the agent to read the exact selected file and use its `developer_instructions` or Markdown body. Ignore host-specific model, permission, tool and launch settings. Never assume registration. A missing or invalid binding is a gap. No edits, implementation, publication, user decisions or further delegation by a seat.

For prep and execution recon, use the requested specialist, including the debugger or deep research analyst when called for. Follow the shared parallel recon steps and load the actual [phase preflight](../phase-preflight/SKILL.md) and [code council](../persona-council/references/code.md) before decomposition. Preserve project guidance, playbooks, preflight amendments, forks and explicit checks. For review, follow the sequence below.

## Run the review

1. Read review §§0–1. Use the verified phase table, first open entry, project guidance, design, technical, code map and ledger. Through the same verified entry run `-- graph <slug>`, `-- playbooks <slug>` and `-- lessons recall <paths>`. Keep the parent and dependency decisions.
2. Run the default [persona council](../persona-council/SKILL.md) on the **whole spec first**. Use its project persona library when present. Give each independent seat only the spec folder and the verbatim question in review §2 as the substantive brief. Launch together. Verify each point, resolve genuine forks with the user now and apply verified local corrections before the panel. Keep council attribution.
3. Send all five §3 prompts on the updated spec to separate reviewers together. Include each selected persona, the exact output contract, current phase table, graph, relevant ledger paths and playbooks. Add project lessons for prior art. Never share one report with another reviewer. Record each agent ID, lens, selected path, outcome and any capacity limit. Use returned reports only. Idle, timeout, empty or failed output supplies no verdict. If slots are limited, report the gap and use as much parallelism as available for the remaining distinct seats. Never label batches as simultaneous. Preserve missing lenses and gaps in the report and findings. Do not poll indefinitely or silently fill a seat yourself.
4. The reviewer root synthesizes under §4. Verify code and prior art, deduplicate, classify and credit. Run `-- lessons candidates <slug>`. Pause for the user's answers at every genuine fork before applying it. Never infer approval from a launch, a report or a commit. In the §5 frontmatter, use the date and slug from the filename. List only responding §3 specialist names once in `agents`. Record the council separately in the body. Report partial coverage explicitly.
5. Write one new dated immutable file under `reviews/` per §5 before applying panel changes. Include the native evidence below. Keep rejected, superseded and unverified findings. Never overwrite earlier reviews. Apply verified corrections and ledger decisions under §6 within local scope. Use the packaged timestamp helper with the exact spec CLAUDE.md path. Run per-file doctor, named doctor and graph. Correct validation errors before committing.
6. Inspect staged paths and diff. Commit only the named spec's review changes as one §7 local commit on the supplied base. Verify clean status. Repeat the reviewer entry with `--reviewed-at <full-commit-id>` and no command tail. It checks commit scope and the review record, then ends the reservation. A refusal keeps the reservation. Preserve the checkout and report the issue. It cannot verify reviewer reasoning, concurrency or approvals. Report §8 with actual coverage, evidence, commit and pending work. No publication, safe-close claim or automatic execution.

## Native evidence in the §5 review

Keep all four frontmatter fields and the §5 sections. These record conventions apply only to newly written native reviews. Use one plain Markdown bullet per row and reserve the pipe for field boundaries.

Under **Summary**, after the verdict, council coverage and capacity limits, include one row for each of the five specialists.

```markdown
- Specialist | <role> | <agent ID or -> | <outcome> | <selected persona path>
```

Copy the path from the native delegate list, including for gaps. The check accepts that exact path or its project-relative override (`.codex/agents/` or `.claude/agents/`) or package-relative default (`agents/`). A different role or lower-priority override fails the check.

Use the actual report's `sound`, `fix-then-proceed` or `rethink` verdict only for a distinct responding agent. Credit exactly those roles in `agents`. For a gap use `missing`, `empty`, `timeout`, `failed` or `idle`, preserving the actual ID when available. Never reuse a report across roles. If none responded use `agents: []`, describe the gaps and limit findings to the evidence available. State explicitly in **Findings** when there are no findings.

Under **Forks put to the user**, write only `- none` if no genuine fork arose. Otherwise include one row per council or panel fork. Write the question and answer as visible text outside HTML and comments.

```markdown
- answered | <question and both positions> | <user's answer>
- delegated | <question and both positions> | <explicit delegation and your reasoned decision>
- deferred | <question and both positions> | <user's explicit deferral>
```

An unanswered fork stops the review before §5. Wait in the same root. Only the user can delegate or defer. For an explicit deferral keep that point untouched and record the open decision under §6. The commit check compares these declarations for consistency. It cannot establish that the reports or answers were actually received.
