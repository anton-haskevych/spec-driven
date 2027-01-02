---
kind: gotcha
applies-to: [phase 7, load-bearing]
created: 2027-01-01T21:13:06-08:00
---

# `checked` may only be set when GitHub was asked about the release

Pauses count from `release_checks.checked`. A merge that was held for a person once got a fresh `checked` with its files, though nobody had asked about its runs. Then a changed policy waited up to an hour. Such a row has 0 now.

The same for the merge time: one silent answer leaves `merged` empty, and without the time from the PR lists a fresh release would count as old.
