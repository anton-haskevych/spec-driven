# The limits

Tried on 2026-12-24 from a Claude cloud session, each once.

| What I tried | Works | What it answered |
| --- | --- | --- |
| Push to `cloud/cloud-workers-probe-7c1e40ab` | Yes | Every push was accepted, though the session's own setup names a different branch, `claude/cloud-workers-probe-7wqe6x` |
| `git push origin HEAD:refs/spec-claims/cloud-workers-probe/9z` | No | `error: RPC failed; HTTP 403`, then `Everything up-to-date`, exit 1. The ref is not on origin, so there was nothing to delete |
| `gh auth status` | No | `The token in GH_TOKEN is invalid.`, exit 1. Misleading: `gh api` works |
| `gh pr list --limit 1` | No | `HTTP 403: GitHub GraphQL is not available from Claude Code sessions; use the REST API`, exit 1 |
| `gh api 'repos/anton-haskevych/spec-driven/pulls?per_page=1&state=all'` | Yes | Returned a pull request. This is the way to do what `gh pr list` does |
| `git fetch origin refs/spec-board/record` | Yes | Fetched to `FETCH_HEAD`, exit 0 |
| See the plugin's `/spec` skills | No | They are not in the session's skill list, and I found no installed copy. Only the source in this checkout is there |

## What this means for a cloud worker

- It can do the work and push it to a branch, and it can read the board.
- It could not take a claim on origin, so someone else has to hold the claim for it. I did not try to write to the
  record.
- The refused claim push ends with `Everything up-to-date`. Code that reads only the last line would take it for a
  success, so go by the exit code.
- It needs its instructions in the message that starts it, or has to read the skill files from the checkout.
