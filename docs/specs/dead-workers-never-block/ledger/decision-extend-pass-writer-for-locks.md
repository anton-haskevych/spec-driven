---
kind: decision
applies-to: [phase 3+]
created: 2026-12-21T19:22:45-08:00
---

# Lock records extend pass-writer.ts

`workspaces/pass-writer.ts` recorded who made a crew pass's lock and cleared it after a crash. `workspaces/abandoned-lock.ts` does this for every lock and replaced it. Rejected: a second owner file beside it, which gives two cleaners.

Changed while building: the record is named after the lock's nonce and written before the lock. The first plan wrote it after the lock and matched name, token and inode, which left a gap where a killed process froze the lock for good.

A `pending` cleanup is recorded too, by the command that launches it. The first plan let it hold forever. Replacing it is safe, because a late child finds another token and stops.
