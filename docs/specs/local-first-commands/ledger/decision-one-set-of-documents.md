---
kind: decision
applies-to: [phase 4+]
created: 2026-12-29T21:01:15-08:00
---

# Specs are read as main plus what this checkout changed

`mainline/load-specs.ts` has the two ways to read specs: `loadSpecsAround` for named ones and `loadEverySpec` for all. Both take
main's documents from the hub and lay the files edited here over them, file by file. Without a main everything comes from disk.
Don't call `loadNodes` for a new command.

- **Which specs belong to an answer** is decided in `graph/around.ts`. A reader that follows links further has to be added there
  and to `answersAbout` in `tests/simulator/one-spec-read.test.ts`, which compares with a full load on random graphs.
- **File by file, not spec by spec:** one ticked box here would otherwise hide main's newer guide.
- **A file that main lacks counts only when Git doesn't track it.** A tracked one was removed on main while this checkout is behind.
- **No table for links.** Searching the text takes about 30 ms for 560 specs.
- **`list` still grows with the number of specs:** about 0.4 s of CPU for 560. Several thousand would need more.
- `context` and `list` still wait for the refresh in `dispatch.ts` first. That is phase 4.
