# Phase 7a: shown boards, waiting crews and the coordinator, measured (2026-12-30)

Source of record, do not edit. CRM with 72 folders. "Old" is #214. Both versions took turns, each on its own copy of the hub. Processor time counts the command and every program it waited for.

## 7a.3: commands that only show, medians in ms

12 runs each, load 23 to 34, nothing changed elsewhere:

| Command | Wall old | Wall new | Fastest new | Processor time old | new |
|---|---|---|---|---|---|
| `list` | 1072 | 1119 | 820 | 2366 | 2024 |
| `board ready --for me --json` | 1103 | 1000 | 794 | 2295 | 1988 |
| `crew overseer` | 1034 | 861 | 771 | 1633 | 1213 |

9 runs each, load 30 to 38, one other folder has a new commit:

| Command | Wall old | Wall new | Processor time old | new |
|---|---|---|---|---|
| `list` | 2075 | 1201 | 5091 | 3222 |
| `board ready` | 1739 | 1124 | 4555 | 3163 |
| `crew overseer` | 1618 | 952 | 3586 | 1204 |

Eight `list` at once, three rounds: 3198 before and 2811 after, processor time 2501 and 2264 each.

**Under a second is reached for `crew overseer`, just about for `board ready`, and not for `list` at this load.** `list` in the calm case is no faster than before: the difference is within the noise. What it spends, from a trace at load 20 with 1.13 s in all:

- its own work, about 0.6 s: reading and parsing 551 spec folders and the board from the hub, then ranking
- 14 short Git commands one after the other, 0.15 s, and 0.03 to 0.05 s for the list of folders
- the count of unpushed commits 0.09 s, `ps` 0.05 s, asking Codex 0.05 s
- Bun and the modules 0.08 s
- the own folder's status runs beside all this. It costs 0.7 s of processor time when the kernel remembers the folder and 2 to 3 s when not, and then it is also what the command waits for (0.6 s, once 2.3 s)

Going lower needs results that are kept ready instead of worked out each time, or Git's file monitor, which CRM has switched off.

## 7a.4: processor time per minute

Real session files, 4 crews with 5 workers. Whatever could change something was refused.

| | Old | New | Of it `ps`, old | new |
|---|---|---|---|---|
| Coordinator, 4 crews (2 runs of 60 to 90 s each) | 9.1 and 11.0 s | 3.8 and 4.1 s | 2.5 and 3.9 s | 0.04 s |
| One crew that waits with 2 workers and no coordinator (3 runs of 60 s each) | 4.7, 4.8, 5.0 s | 2.1, 2.4, 2.4 s | 1.8 s | 0.05 s |

- That is about 1 s a minute for each crew of the coordinator. About 1.3 s a minute of the whole is asking GitHub, once for each project.
- A crew that waits by itself stays above the council's 1 s: 1.0 s of its 2.4 s asks GitHub. While a coordinator runs, `crew wait` leaves both to it.
- Ticks are not in it: 0 to 1.3 a minute here.
- **The largest steady cost is now the process that reads folders:** 9.3 and 9.4 s of processor time each time it runs, at most once a minute for a clone while commands or crews run there. Nobody waits for it, and it was the same size before this chunk.
