# 4. The PR moment

The [common crew rules and commands](../../oversee-crew.md) hold here. The section numbers are theirs.

1. **Check the group.** Its phases are complete in `ready <spec>`, no question is open, nobody is assigned and the work follows `crew instructions <spec> <group>`. The babysitter checks the pre-PR list on the exact head.
2. **Is there a PR already?** Look at it and at the babysitters in `crew overseer`. One still runs: leave it. None runs and the PR is open: go on with step 3, the new one continues that PR. It waits for a reviewer: *After review*. Merged or closed: `pr status <n>`. Never open a second PR for the same work or reopen completed work. Phases finished after the merge get the next PR: go on with step 3.
3. **Ship mode**: for a named crew apply §7, including its default hold. For a board crew use the standing ship mode from live `context status <spec>`, including settings fallback. Only when unset ask in the *Needs you* batch and launch once they answer. Record the answer with `crew direct [--spec <spec>] ship <spec> <mode>`. Stop on refusal.
4. **One deploy at a time.** When the published settings have both `deploy.paths` and `deploy.gate` and the group's files (`git diff --name-only origin/<default>...origin/<branch>`) match `deploy.paths`, launch only while no other auto babysitter of such a PR runs.
5. **Launch**: `crew launch babysit <spec> <group> [hold]` (`hold` for hold-for-review).
6. **Report** the babysitter's last message as one line. A stop-and-ask message goes to *Needs you* instead.
   ```
   Merged #929 lifecycle-email-foundation A
   Merged #931 infra-alarms A · deploy gate passed (crm-prod) · gate recorded for phases 1–2
   Held #930 multi-location-studios A for your review · green · How to review is in the PR
   ```

## After review

The board's needs-you rows tell held PRs apart:

- `pr-review` → *Needs you* once per PR: `#n is green and labelled hold-for-review. How to review is in the PR.`
- `pr-approved` → a babysitter without `hold`, with `--note "<reviewer> approved #n: merge on green"`.
- `pr-changes` → one worker per review, also when it ended without a push: read its last words then. GitHub keeps the decision until the reviewer looks again, so the row outlives the fix.
  1. The review: `gh api repos/{owner}/{repo}/pulls/<n>/reviews --jq '[.[] | select(.state == "CHANGES_REQUESTED")] | last | {id, commit_id, submitted_at, body}'`. When `commit_id` is no longer the PR's head, the fix is pushed and it is the reviewer's turn. A babysitter in `crew overseer` that ended after `submitted_at` has had this review already. Its comments: `gh api repos/{owner}/{repo}/pulls/<n>/comments --jq '.[] | select(.pull_request_review_id == <id>) | {path, line, body}'`. Check `gh`'s exit code: an error body is valid JSON too.
  2. The final PR of a spec branch: `crew launch babysit <spec> default hold --review <id>`. Any other PR: `crew launch execute <spec> <group's last phase>`, with the extra note `<reviewer> requested changes on #n. Address each comment, push, and save the review outcome in a fresh phase note.` Both take one `--note` per comment (file, line, text).
