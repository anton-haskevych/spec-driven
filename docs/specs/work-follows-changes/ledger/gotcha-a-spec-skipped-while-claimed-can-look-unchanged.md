---
kind: gotcha
applies-to: [phase 4, 7]
created: 2027-01-01T19:19:39-08:00
---

# A spec that was claimed only while the settle ran is skipped, and the stamp doesn't show it

Solved in phase 3: the settle names the specs it passed over (`passedOver`), and `noteJudged` compares them with the claims of the stamp. Silence of GitHub counts as a release that is still open (`asksGitHub`). What follows is how it was.

`publishLive` skips claimed specs and asks for the claims again at each try. When the claim is gone before the next round, the stamp is the same as before the settle, so nothing says that the spec was left out. Today the check every five minutes finds it. Before that goes, a skipped spec has to count as left behind.

GitHub that gave no answer for a release ends as "waits" too, because `observe` keeps the earlier reason (`sync/release-observe.ts`).
