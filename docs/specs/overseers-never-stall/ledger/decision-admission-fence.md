---
kind: decision
applies-to: [phase 3, 4, 5, 6]
created: 2026-12-20T21:03:01-08:00
---

# Keep membership readable during the admission upgrade

Changing the membership format would block older workers from releasing existing assignments. Their allocators also require exclusive creation of crew-capacity.lock. The first ordinary FIFO admission installs a persistent version marker there. Updated allocation and enrollment share crew-capacity-fifo.lock. The marker remains after release and must survive cleanup. Older callers can finish assignments but cannot start new work through that lock.

Do not erase the marker to roll back. Drain competing starts and reconcile pending resumes and offers before a coordinated downgrade. A legacy resume token requires matching receipt evidence. Preserve unknown tokens and active senders.
