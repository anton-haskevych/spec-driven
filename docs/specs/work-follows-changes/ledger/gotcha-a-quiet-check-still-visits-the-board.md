---
kind: gotcha
applies-to: [phase 2+, load-bearing]
created: 2027-01-01T19:05:43-08:00
---

# A check with nothing new still fetches and reads the board

Gone since phase 6: the plan of a write runs on the confirmed board first, and only what it would change goes there. `one-settle.test.ts` counts both, and a quiet settle has 0 calls to the board. What follows is how it was.

A finished phase whose merge can't be proven stays in `olderMerges` (`sync/older-merges.ts`). Once GitHub confirmed that merge, every settle hands it to `recordOlderMerges`. `writeRecord` then fetches the board's tip and reads its documents one by one, before it finds that nothing changes. That is an `ls-remote` and one `cat-file` for each document.

A fake record starts no process for it, so a count of Git questions alone looks low. `tests/many-merges.ts` counts the calls to the board beside them. A phase that claims "asks nothing" has to bring both to 0.

"Commit is missing" never gets there: unknown isn't kept.
