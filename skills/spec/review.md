# Review Mode

## Overview

If you prepped or created this spec, launch the independent review once, stay out of the panel and stop after reporting what you can verify. Otherwise lead here. Register once before reading the plan. Run the whole-spec council, verify its findings, resolve consequential forks with the user, apply corrections and refresh affected inputs before delegating to all five independent specialists.

Verify and synthesize the reports yourself. If reports are missing, name them and mark the review incomplete. Save the review, apply verified findings to the plan and ledger, make one review commit and report publication separately. Review includes plan corrections and excludes implementation unless the user changes the scope.

## Who reviews

Authors follow [Sending a review](SKILL.md#sending-a-review) even if delivery fails. Only the independent lead continues below.

**The flow is autonomous except at forks.** No "which findings should I address?", no slug confirmation, no "shall I apply this?". Mechanism-level choices you resolve yourself and state. But when reviewers genuinely contradict each other on a design decision, or a finding would reorder scope across specs, or the panel says the approach itself is wrong — **pause and put the fork to the user with your recommendation before applying.** Those are their calls, and they'd rather answer three questions than unwind a spec rewritten on a reviewer's authority.

## 0. Preconditions

For ordinary plan review, include the readiness line from `plan show <name>` in the panel’s context. Check a reported overlap against the actual edits and a release wait against the group that must ship first. Compare the proposed revision with that prediction. For an unstarted spec, expect `review first` until a review lands. A proposed edit leaves unanswered questions open. Preserve ownership and approvals.

**[Register the session](references/tools/sessions.md#sessions)** once you know which spec it is (§1), and before you read it, so the sessions executing it hear that a review is about to change its plan: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts session register review <spec> --title "review <spec>"`. It first brings the default branch, when this checkout has it, up to origin's, so you read today's specs and not those of an old main. In a worktree it leaves the files alone. Report its lines. A `main folder:` line warns that files here may be stale. Report it and check this plan against origin before relying on it. Leave other plans alone. Follow [Send to origin](references/send.md) for a conflict reported by this plan's publication. `The board is off here` or an unreachable origin means that nobody else sees this session, so carry on. Without Bun, skip it.

Then run SKILL.md → *Preconditions*. A legacy spec without `ledger/` follows `legacy-layout.md` → `create`, `prep`, `review`, `handoff` (offer to create the ledger before writing entries).

## 1. Identify the spec

For several authorized corrections to the same plan, follow [the revision flow](references/plan-changes.md#revise-existing-work-together) after synthesis. Preserve the exact original task wording in `ifText`. A new preview cannot authorize overwriting a concurrent correction. Leave cross-spec transfers to the explicitly scoped update.

Determine which spec to review from conversation context. If ambiguous, ask the user to confirm. Complete §0 once for that spec. The other sessions' packs list this one as `Session: review by …`. Read in parallel:

- `design.md` — problem, decisions, UX flows
- `technical.md` — API contracts, data models, architecture
- The phase table: `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts context status <name>` — what's done vs. planned, wherever the spec lives ([Plan changes](references/plan-changes.md)); without Bun, `progress.md`. Paste it into every reviewer's prompt as `[phase-table]`: a spec on the board keeps only a stub `progress.md`.
- `ledger/INDEX.md` (if it exists) — existing learnings already captured
- `code-map.md` (if it exists) — load-bearing files this spec touches
- The current phase entry (the first open phase in that table — either `phases/phase-<N>-<slug>.md` or `phases/phase-<N>-<slug>/plan.md`)

Then run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts graph <name>` (skip without Bun). Pass its output to every reviewer, together with the `ledger/INDEX.md` paths of the `part-of` parent and every `needs` target. Decisions already made in a parent or dependency are settled context, not findings; flag a spec that contradicts one. Undeclared overlaps in the output are integration-architect material.

Run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons recall <every path in code-map.md>` and append its output to the prior-art reviewer's prompt as its project lessons (without Bun, grep `^paths:` in `docs/specs/_ledger/` instead).

Also run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts playbooks <name>`. If it prints playbooks, pass them to every reviewer as house rules for this kind of work: a spec that breaks its playbook is a finding.

Note the spec path — you'll pass it to each reviewer along with the list of files they should read.

## 2. The persona council first

Before any reviewer, settle the big picture: the five reviewers lock in low-level detail, so the shape of the design is decided first. Run `spec-driven:persona-council` (Skill tool) on the whole spec. Its brief is the spec folder's path and this question, word for word:

> I want to make sure that this whole spec has clean architecture, clean layers, and no code smells. I want to make sure that it's just built in a proficient, logical way that doesn't have any hidden or untested logic.

Keep that base question. Append any extra user guidance verbatim to each intended council and specialist prompt, including preferences, recommendations and focus areas. Apply general guidance to everyone. Keep role-specific guidance with its intended reviewers. Label additional context from the author or coordinator separately and pass along relevant facts, references and open questions. Let each reviewer assess recommendations independently. The seats read the spec themselves. No suggested verdict or invented options.

When the council is back: verify each point against the code, then apply the verified changes to the spec as §6 says (left uncommitted; the review commit carries them). A call that changes the approach or the scope goes to the user now, before the reviewers spend anything, and their answer is applied too. Keep the council's points: they go into the review file's findings, credited to the council. Refresh any inputs from §1 affected by corrections before sending specialist prompts, including the live phase table, readiness and graph when the plan changed.

For the integration architect, read `plan show <name> --json` and `plan show <name> --phase <id> --json` for each phase after council corrections. Supply the live tasks, kind, `code` fallback, edges, `why`, incoming waits, approvals and questions at the same plan version. The overview alone omits task text. Without Bun use every file entry or the [board record](references/plan-changes.md). Flag incomplete coverage when a source is missing.

## 3. Launch 5 review agents in parallel, on the updated spec

In Claude, send a **single message with 5 Agent tool calls**. In Codex, use all available native slots and launch the remaining roles as slots free up. Keep all five independent. A busy slot delays a launch. Wait for outstanding reports and fill each freed slot. Apply the same capacity rule within the council. Finish the council before starting any specialist. Each agent gets the spec path, the applicable guidance and context from §2, and reads the files itself.

At delegation open [specialist prompts and output contract](references/specialists.md). Give each of the five independent reviewers the shared inputs, its named prompt and the verbatim contract. Use its selected persona, including project overrides. Collect all five reports before calling the review complete.

The following tool and mailbox rules apply to Claude. Pass `run_in_background: false`. **Each agent's tool result IS its report** — it arrives inline, in this message's results. There is nothing to retrieve, poll, or collect afterward.

**These reviewers are one-shot and throwaway. Do not put them in a team.** Specifically, in this flow:

- Do **not** use `TeamCreate`, `team_name`, or the `name` parameter — naming an agent makes it an addressable teammate on the mailbox channel, which is the wrong channel for a report.
- Do **not** use `SendMessage` to nudge, ping, or ask a reviewer for its report. `SendMessage` starts a *new inference turn* on that agent; when that turn ends it emits another idle notification, which looks like another stall, which invites another nudge. That loop is self-sustaining and produces no report.
- Do **not** treat `{"type":"idle_notification","idleReason":"available"}` as a failure. It is a mailbox event with **no payload** and it is not the completion signal. Reports arrive as tool results (foreground) or `<task-notification>` (background) — never as idle notifications.
- Do **not** read an agent's `.output` file. For local agents it symlinks the full JSONL conversation transcript and will overflow context.

**On both hosts**, inspect the original attempt after an interruption. Recover within this review where possible. If a delegate ends without a report or cannot run, preserve the other findings and name the missing role and reason. Continue synthesis once all attempts are accounted for. An explicit clean verdict counts as a report. Silence never does. Never poll a finished attempt or open another top-level review.

## 4. Synthesize — in this thread, yourself

Do **not** spawn a synthesizer agent. You do the synthesis.

### Don't go silent

As each report lands, relay its gist, what remains and any conflict. Give a short update before verification and when the verdict is ready. State the actual number received and any gaps.

### Verify before you believe

Reviewers assert; you check. Before a finding enters the verdict:

- **Claims about existing code** ("`Foo.java:36` issues tokens without a `scope` claim", "`get-slugs.mts:15` reads the view counts the phase deletes") — open the file and confirm. Mark each finding `verified` or `unverified` in the review file.
- **Claims of live bugs in shipped code** — always verify end to end before reporting; a false "prod bug" headline costs more than a missed one.
- **Prior-art claims** ("the codebase already does this at `X`") — confirm the exemplar actually covers the same concern.
- **A reviewer's fixture-dependent test claim** ("the tenant-token → 403 test passes") — check whether it passes for the right reason.

Findings you cannot verify stay in the review file marked as such; they don't drive spec edits.

### Deduplicate, classify, weigh

Merge findings that describe the same defect from different lenses; keep the sharpest framing and credit every persona that raised it. Classify each by signal:

- **consensus** — ≥2 personas independently
- **unique-insight** — one persona, verified, load-bearing
- **contradiction** — personas disagree on the same design decision
- **superseded** — a mitigation for a component another accepted finding replaces or deletes

Assign severity on *your* judgment of consequence, not on the reviewer's label. A `medium` from one reviewer is a `critical` if you verified it takes down a nightly job for every tenant.

Where a reviewer's recommendation conflicts with the project's own rules (CLAUDE.md, ledger principles), the project's rules win — note the reviewer's position in the review file and apply the rule-compliant fix.

A reviewer finding that undoes a council change already applied (§2) stands only if it shows, verified in code, that the change breaks something; otherwise the council's change stays.

### Sort forks: yours vs. the user's

SKILL.md → *Say if wrong* decides which is which. Resolve the defaults yourself (SSM parameter vs. context value; ship the shared-file change ahead of the phase vs. inside it): pick, state the reason in one sentence, move on; the final report lists them as "resolved by me". Its forks go to the user, and for a review two more:

- The panel's verdict is that the approach itself is wrong
- A **graduation candidate** touches this spec (run `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts lessons candidates <name>`): a project lesson that has hit 3+ specs and has no guard. Ask whether this spec should carry a guardrail phase that makes it impossible (CI job, hook, lint or ArchUnit rule, test helper). Recommend yes when the guard is small and this spec touches the lesson's paths. A yes adds the phase and, once it lands, sets the lesson's `enforced-by:`.

For each fork: the question in one line, both positions in plain language, your recommendation, and what it changes downstream. Two to four forks is normal; ten means you're not deciding enough yourself. Ask them all in one message, then wait. Fold the answers into the synthesis before writing the review file. If the user says "your call", decide and record it as a decision ledger entry with your reasoning.

Only after the forks are answered do you proceed to §5.

## 5. Write the review to `reviews/`

Save the full synthesis before applying the specialist findings. Include the council corrections already made in §2.

Follow [review naming and extraction](references/writing.md#reviews-and-research-semantics). Create the reviews folder if needed. Choose a slug from the dominant theme (e.g. `integration-boundaries`), falling back to `phase-<N>-collegium` for the active phase. Choose it yourself.

Create `docs/specs/<spec-name>/reviews/YYYY-MM-DD-<slug>.md` with your full synthesis — every finding, including the ones you rejected or couldn't verify, with the reason. Include frontmatter:

```markdown
---
date: <YYYY-MM-DD>
spec-phase-at-review: <phase number and name at review time>
agents: []  # Fill with only the specialist role names that returned reports.
slug: <slug>
---

# Review — <slug>

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

<Give the verdict and council participation. Name reporting specialists and any missing roles or capacity limits. Mark the review incomplete if any required report is missing.>

## Forks put to the user

<each fork, both positions, the user's answer (or "your call" → your decision)>

## Resolved by the synthesizer

<mechanism choices you made yourself, one line of reasoning each>

## Findings

<full list, deduplicated, classified by signal (consensus / unique-insight /
contradiction / superseded), with severity, verified/unverified, personas that
raised it, and recommendation per finding>

## Rejected or unverified

<findings that did not enter the verdict and why>
```

**Never edit this file after writing.** If a later review contradicts it, the new review lives in its own dated file; both stay on disk.

## 6. Apply the findings — autonomously

The forks were answered in §4; nothing else waits for confirmation. No per-finding prompts. Process every finding that entered the verdict by its shape:

### Spec corrections

Apply verified prose corrections directly to the spec, including guidance and file lists. For a single independent plan edit, follow [Plan changes](references/plan-changes.md) after `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts join <spec>`. Report the result. For linked changes use one [protected revision](references/plan-changes.md#revise-existing-work-together) in the plan's current home. Skip a separate join for this revision. It verifies enrollment itself. Keep every council and specialist report and the original preview through recovery. If publication is uncertain, say “I’m checking whether the correction landed.” Reconcile that preview before reporting success. On a conflict show both wordings and preserve the reports. Use the exact reviewed task wording in `--if-text` or `ifText` for edits and drops. Reread on conflict.

Check every phase yourself against the [work kinds](references/layout.md#work-kinds), even without a finding. Within the agreed scope, correct these without another approval round.

- **Wrong or missing kind.** Sort old `code: false` phases from their actual deliverables. Use `phase set <spec> <phase> --work <kind>` for an isolated correction. Preserve shipped work, completed tasks, proof and answered questions in place. Separate remaining work when history prevents relabeling.
- **Mixed work.** Use `plan revise` to give each kind its own phase. Move only open tasks by ID. Trace incoming waits, including ranges and other specs. Keep each real dependency with its result, restore any lost prerequisites and recheck [reasons](references/layout.md#which-phase-waits). Put release-only waits on the setup that releases.
- **Approvals.** [Move a pending design approval](references/plan-changes.md#move-a-pending-design-approval) upstream. Keep implementation behind it. Move an outward approval with the actions it guards, in order, into setup after the required build or release. Keep its consumers waiting. Check in preview and after apply that the original question follows its task and stays unanswered. Never infer consent or drop a gate.
- **Unnecessary waiting.** Apply the [check rule](references/layout.md#when-a-check-earns-a-phase) even after release. Keep real decisions and their consumers. Return branch QA to implementation or `pr-opening.md`. Leave routine release confirmation to the babysitter. Remove time and run-count waits, then [retire obsolete phases](references/plan-changes.md#retire-a-phase) without losing dependents.

Reread the affected phases after apply. Check waits, reasons, evidence and pending approvals against the originals. Report any blocked correction and preserve the work. Leave changes outside this spec to an authorized update.

Respect supersession annotations: when a substitution finding replaces or deletes a component, apply the substitution and skip the mitigation findings marked `superseded-if-accepted` for that component (they stay preserved in the review file).

### Ledger-shaped findings → create/update ledger entries

Promote the actionable cross-phase findings (typically 3–7; skip purely informational ones):

- Decisions the team should lock in ("we're decoupling X from Y") → `decision` kind
- Traps future agents will hit without warning ("Z silently drops data at >10k records") → `gotcha` kind
- Standing rules that emerged ("all new handlers must use the audit port") → `principle` kind
- Domain facts that weren't previously documented ("the `user_id` on invoices actually refers to the studio, not the customer") → `domain` kind

Write each per [Ledger entry format](references/ledger.md#ledger-entry-format) and [Write discipline](references/ledger.md#write-discipline) (narrowest correct `applies-to`, `created:` from `spec-bump.sh --now`, update a near-duplicate in place, add the INDEX row).

### Answered forks → apply the user's answer, ledger the decision

Every fork from §4 has an answer by now. Apply it to the spec and write a `decision` ledger entry recording both positions, the answer, and the reasoning — so the next session doesn't re-open it.

If the user explicitly deferred a fork ("leave it open for now"), create `ledger/decision-<slug>.md` with `**Status: open — needs a human call.**` as the first body line, add its INDEX row, and leave the spec's current shape untouched on that point.

### Fundamental-rethink verdicts → the user already answered

A "the approach is wrong" verdict is a fork and was put to the user in §4. If they accepted the rethink, apply it — including rewriting the spec — and record the decision. If they rejected it, apply only the findings that stand regardless, and record the rejection with their reasoning so future reviewers don't re-raise it.

### Clear the stale flag, bump the timestamp

If `CLAUDE.md` carries `stale: "<text>"` and this review re-planned what it names, delete the `stale:` line; a review that left that part untouched keeps it. After all edits: `bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh <spec-name>`.

## 7. Commit

One commit containing everything the review produced — review file, ledger entries, INDEX rows, spec edits:

```bash
git add docs/specs/<spec-name>/
git status  # verify ONLY the spec folder is staged
git commit -m "[review] <spec-name>: <slug> — <N> findings (<X> spec edits, <Y> ledger entries)" -- docs/specs/<spec-name>/
```

Never sweep unrelated working-tree changes into the review commit — stage only the spec folder.

**Then send it to origin, every time.** A review never hands off, so nothing after it would. `spec.ts settings` says where spec docs live:

```bash
bun ${CLAUDE_SKILL_DIR}/tools/spec.ts publish-docs <spec-name>   # docs: main — saves for publication on the default branch
bun ${CLAUDE_SKILL_DIR}/tools/spec.ts push                       # docs: branch
```

Include each project lesson changed by this review in the scoped commit and pass its path with `--also <path>` to publication and close. Follow [*Send to origin*](references/send.md), including its retry for a refusal that names a command. Keep its lines for §8. A refusal still standing after it means the review is committed here and **not on origin**; §8 leads with it.

## 8. Report and stop

A refusal from §7 or §0's registration comes first, alone on its line: `⚠ Not on origin: <the refusal line as printed>`; when there are two, the `main folder:` line, which holds the cause. Then open with SKILL.md → *Reports* (Impact: what the applied findings change in the plan, in plain words), then print a compact summary — this replaces every interactive step:

```
Review: reviews/YYYY-MM-DD-<slug>.md (immutable)
Panel: <council and specialist reports received by role, any limits and missing roles>
Committed: <hash> — [review] <spec-name>: <slug> — …
Remote: <the saved, published or held result from §7>
Findings: <N> total — <X> applied to spec, <Y> ledgered, <Z> review-file only, <W> unverified
Forks: <K> answered by you (ledger slugs), <J> resolved by me, <L> left open
```

If any report is missing, say **Review incomplete** and identify the gap even if publication succeeded. When the board offers execution despite a gap, flag the discrepancy beside the menu. Leave board readiness unchanged.

For both hosts, keep any `main folder:` warning separate from delivery. A saved local version can still be publishing. A requested session waiting for that version starts automatically when eligible. Preserve a pending start and its original host. Never infer a start from a save.

Follow with 2–5 bullet highlights of the most consequential changes applied, then the close sentence from `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts close-check <spec-name>` (SKILL.md → *Reports*; after a `⚠ Not on origin` it says `Not yet:`), then SKILL.md → *Next sessions*, with this spec's first ready phase at 1. Then stop: do not ask whether to address findings or propose anything outside that block.
