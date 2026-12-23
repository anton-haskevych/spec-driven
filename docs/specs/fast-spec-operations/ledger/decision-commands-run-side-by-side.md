---
kind: decision
applies-to: [phase 8, 9, 10, 11, load-bearing]
created: 2026-12-23T13:57:56-08:00
---

# Commands run side by side, no lock keeps them apart

The writer lease never kept two commands apart. It guarded two jobs that have turns of their own now, and it made a crew wait for board edits. Both are gone. So a rule that needs "nobody else at the moment" belongs in one hub transaction or a hub lease that ends with its process.

What a command checked when it began can be old when it writes. Ownership is asked once, right before it runs, and `min_writer` again in every hub write. A step that can't be undone and comes after a long wait asks again by itself, as `pr open` does before it marks a PR ready.
