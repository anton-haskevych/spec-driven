# Phase 7a: measured after (2026-12-30)

Source of record, do not edit. CRM with 72 folders, each version on a copy of the hub of its own that it had settled on first. Old (#214) and new took turns, five runs each, medians in ms, load about 31. Processor time counts all programs the command waited for, and not what it started behind it.

| Command | Wall old | Wall new | Processor time old | Processor time new |
|---|---|---|---|---|
| `crew tick --no-launch` | 4789 | 2734 | 9059 | 2533 |
| `crew overseer` | 1415 | 1518 | 2341 | 1920 |
| `list` | 2865 | 3430 | 5907 | 5311 |
| Eight ticks at once, each (one round) | 8204 | 3768 | 5278 | 2112 |

- `overseer` and `list` are no faster in wall time. The difference is within what the load moves. `list` still spends most on the `git status` of its own folder.
- `ps` in a tick: 13 before, 2 after with only live session files. The runs above had one file of a dead session, which is asked about every time, so they show 4.
- `crew wait` for 25 s without a worker at work here: 0.76 s before, 0.35 s after, start included. With workers here the old one also ran `ps` twice every 2 s. That case and the coordinator were not measured again.
- The work behind a tick (eight folders with one thread, about 1 s of processor time each, at most once a minute for a clone) is not in the table. Before, ticks read two every 15 s with all threads at about 2.3 s each.
- `crew start` and `crew launch` were not timed as a whole. Their check of every folder costs 2.6 to 4.3 s of processor time and is unchanged.
