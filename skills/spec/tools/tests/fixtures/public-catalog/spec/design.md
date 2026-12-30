# Right hours when everybody looks at once

When a storm closes branches, visitors see "hours unavailable" or yesterday's hours. Two families stood at a locked door in November. Visitors should get the right hours in those bursts.

## Decisions

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Order | Compare the readers, then merge the lookups | Merge first | The answer shouldn't wait for the merge |
| What decides | Right hours and the slowest answers, then database room, recovery and extra cost | Average speed | Visitors notice those |
| Connections | One client per request since October | One shared pool | The pool leaked connections |

Open: putting the persistent reader live was suggested. Nobody agreed to it.
