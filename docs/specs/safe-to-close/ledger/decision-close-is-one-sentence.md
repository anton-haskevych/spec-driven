---
kind: decision
applies-to: [general, load-bearing]
created: 2026-11-28T19:39:03-08:00
---

# The close is one sentence from close-check, never a checklist

Anton, 2026-11-28: "I don't really care about the checklist … The only thing I want to see from the agent is that he
will say, 'Hey, I committed and pushed all the docs. All the information that I acquired is written into the docs …
reconciliated and up to date because I updated it.' … and then it will say, 'Yes, you can close'." And: "whatever work
he has done (like PRs, commits, changes, etc.) is on their remote main, so that it's not just lost somewhere locally."

Every work report ends with one of design.md → *The close sentence*: Safe, Branch, Unopened (no PR yet in the middle of
a group; review 2026-11-28) or Blocked. `spec.ts close-check <spec>` prints it as its last line after the send, and
modes print it as is: the words live in one file and never come from the agent's memory. It goes right after the mode's
block, before *Next sessions*. Blocked names one thing and what the session is doing about it. Crew workers keep their
`Crew:` line and print no sentence.
