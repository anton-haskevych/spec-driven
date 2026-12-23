---
kind: principle
applies-to: [phase 1+, load-bearing]
created: 2026-12-22T23:42:18-08:00
---

# What Anton typed is read from the chat he typed it in

The chat's own history survives a crash, so messages are never copied or forwarded as text. The hub keeps a mark per chat of the crew, `run_overseers.noted_through`, and every briefing reads all chats past their mark. An event or a message between chats only wakes someone.

One mark per crew does not work: message ids belong to one chat, and the second takeover would forget what was left in the first. Four of five reviewers found this.
