# Phase 4: persona council on the plan (2026-12-29)

Scope: who may answer from old facts, what a process of its own does, and what people read meanwhile, with several versions on one hub. Council: Robert C. Martin (coherence across the use case, layers), Martin Kleppmann (old reads, dying processes, mixed versions, maintainability), John Ousterhout (does each piece earn its place, smells, clean code), Kent Beck for the agent who reads it (tests, wording).
Inputs: the recon and preflight notes beside this file. Opinions from reading. No tests were run.

## Verdicts

| Question | Martin | Kleppmann | Ousterhout | Beck |
|---|---|---|---|---|
| `needs` for each command, hub answers, look behind it | yes | yes | yes | yes |
| `context` as one class | an assigned worker is `fresh` | same | same | – |
| New files `look-behind.ts`, `settle-main.ts` | neither | settling elsewhere is fine | neither | – |
| Saved copies | own read time | table, own read time | private refs, no table | – |
| `pushedBranch` for `cloudReader` | yes, "never read" apart | only with a rule for leaving workers | yes, "never read" apart | yes, same |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| `needs(args, given)`. `context` with an assignment is `fresh` | Three seats. `worker-startup.ts:52` decides by a board under a minute old |
| No `look-behind.ts`. When a look is due stays in `look-soon.ts`, the wait in `bring-up-to-date.ts` | Martin, Ousterhout. One owner of the lease |
| No `settle-main.ts`. `look-main.ts --settle` only settles, started by whoever's round brought new PR data | Martin, Ousterhout. Ousterhout would drop it for commands, which loses it when commands always read first. A flag costs nothing |
| A look runs in the clone that asks, when that is known. `list` and `board` read main with local Git only | Martin, Ousterhout. `mainline/load.ts:76` fetched main's commit in a second clone. Whoever starts work still brings it |
| A look that was started and never noted its end: the next command waits for a round itself | Kleppmann, Martin. A process that dies stores no failure |
| Rounds list saved copies and other people's branches, with a read time of their own (`left_at`) that makes a round due. Never read is "not checked" | Kleppmann, Martin. Rounds of older versions keep the rest young without reading these |
| Their commits are fetched after the round, outside its lease, by the look. `context` fetches nothing and says what isn't here yet | Martin, Kleppmann. The lease is 45 s, a copy can take 60 |
| `context` notes the claims of ended sessions as closings and the sender gives them back | Ousterhout found the wait: `dispatch.ts:91` pushed first. `sessions/closings.ts` does this for sessions that close |
| Claims from the hub are always kept. "stopped here" needs a good last round and claims under 3 minutes old, else "last worked here" | Beck, Kleppmann |
| A leaving cloud worker isn't handed over by a branch that was read before its time was up | Kleppmann. The strict condition protected exactly this, by accident |
| Silence at Codex counts to the last good look | Beck. `worker-needs.ts:21` counted to now |
| The outage line only for `hub` commands, with the date when it isn't today. A failure on this computer is told as what it is | Beck, Martin |
| `spec-field-write.ts:36` no longer asks how old the board is | Martin, Ousterhout. The saved change carries `expected`, and `fieldPlan` compares it again when it is sent (checked) |
| `startup` starts a look and never waits for it. No sender start of its own, because the look wakes it | Ousterhout |
| First test asserts a known row, one look and no word about age. `context execute` runs with a network that never answers | Beck, Ousterhout |

## Not adopted, and why

- **Private refs instead of a table** (Ousterhout). Every clone would have to fetch everybody's copies before one can be named, and another clone would say "not checked" for good.
- **Wait up to three seconds at a prompt of a session without a spec after a night** (Beck). Plain sessions should cost nothing. The prompt starts the look, and it is done before most commands run.
- **Move the release of ended claims into the look** (Ousterhout). It needs to know which sessions live, which is a question to the apps. The sender has the delivery already.

No forks.
