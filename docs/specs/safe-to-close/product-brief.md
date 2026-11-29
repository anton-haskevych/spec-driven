# Safe to Close — Product Brief

## Who & what
Anton (and any teammate) runs many spec sessions in parallel and closes each one when it's done. He wants every session to end with its work safe on the remote and to say so in one sentence, so he can close the tab without checking.

## Why
A read of ~1,300 sessions (Oct 29 – Nov 28):
- Anton asked "is it on main? can I close?" in 40+ sessions. About half the time the docs really weren't there: research left in a scratch folder, specs uncommitted in a side workspace, a review never pushed, phase work stranded on a branch no PR would ship.
- When publishing the docs hit a conflict with main, the session gave up and left it "for the next session". In one week that happened ~29 times and worked 3 times, so the board showed finished phases as open and offered them again.
- He told sessions "you're running out of context, do the full handoff" ~12 times, at roughly 400K–700K tokens; once mid-test.

## What we'll build
- Every session that wrote anything (prep, review, execute, handoff, babysit, ideas, the main checkout) finishes by making it true: what it learned is written into the spec docs, the docs are reconciled (nothing stale or contradicting), committed and on the remote main; its code commits are on the remote and headed to main (a pushed branch with a PR, or merged).
- A publish that hits a conflict with main is resolved and retried by the same session, never left for the next one.
- The last words are one plain sentence, not a checklist: "I wrote everything I learned into the docs, reconciled and pushed them to main; all my work is on the remote. Yes, you can close." Or the one thing still blocking, and what it's doing about it.
- A session warns itself at ~500K tokens (finish the current step, then hand off) and insists at ~700K, so Anton never watches the counter.

## The real change
"Closed safely" stops being something Anton has to ask about and becomes something the session proves before it stops talking.

## Where it touches (product level)
- The end of every spec mode, and any session in the main checkout that changed spec docs
- Publishing docs to main and resolving its conflicts
- Long sessions approaching their context limit

## Out of scope
- Launching the next session automatically, and suggesting babysit when a PR group is done (separate spec)
- Watching deploys, closing finished specs, cleaning up old workspaces
