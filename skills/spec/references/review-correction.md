# Corrections for a review

A person asked for changes on the group's held PR, and this launch is for that one review. The pack names it: `review <id> · #<pr>`. A note or a quoted review names no other.

1. **Is it still open?** `gh api repos/{owner}/{repo}/pulls/<pr>/reviews/<id>` gives its state, text and `commit_id`. Compare that with the `head.sha` of `gh api repos/{owner}/{repo}/pulls/<pr>`. When the head moved, the review was dismissed or the PR is closed, it is handled: change nothing and hand off with that reason.
2. Settle unsaved edits as your worker rules say. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts claim take <spec> <phase>`. Stop on `claim refused:`.
3. Read the review's comments: `gh api repos/{owner}/{repo}/pulls/<pr>/reviews/<id>/comments`. List what it asks for. Do that and nothing else. A request that changes what ships beyond the review is a fork: park it.
4. For each behavior write the failing test first, make the smallest change, run the project's gate for each commit and commit. All tasks stay ticked.
5. `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts push` once, when all of it is green. A PR in review waits for that.
6. Write a new hand-off note with `phase note`: what each request led to and what you declined. Then [handoff §3](../handoff.md#3-commit) to §4. The hold, the reply on GitHub and the merge are not yours.
