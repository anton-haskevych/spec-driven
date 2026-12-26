# Pipeline Review — Technical

Paths under `skills/spec/tools/`. Ground truth: `research/2026-12-25-wave-1-*`.

## Many cards at once
`card revise --file <changes.json> [--apply]`, modelled on `plan revise`: without `--apply` it checks and prints a preview, with it it writes in one batch (`maxOps` 2000).

```json
{ "changes": [
  { "card": "c61", "version": 4, "set": { "priority": "p2", "due": null, "work": "code" } },
  { "card": "c327", "version": 2, "close": "live since 2026-12-20, #1567" },
  { "card": "c134", "version": 1, "drop": "not a customer any more" },
  { "add": { "title": "…", "quote": "…", "app": "pipeline", "ref": "run/finding", "commitment": "promised", "priority": "p1", "tags": ["…"] } }
] }
```

- `version` is what `card list --json` gave. A card that changed since is left out and named; the rest goes through.
- Rules in `cards/revise-rules.ts`, pure: more than 5 P0s after the change is refused with the P0s listed, unless their number goes down; `add` with a title that shares 60% of its words with an open card, or the same `ref`, is held and names that card.
- `close` and `drop` keep today's rules, and `one-board`'s: an open spec keeps a card.
- Not queued offline: it says so and writes nothing.

## A run
`~/.spec-driven/pipeline/<project>/`, outside every repository. `<project>` as the hub names it.

```
state.json                      cutoff per source, last run, code version checked
decisions.jsonl                 piece id, decision, reason, date, card
runs/<date>/scope.json          period, sources, slices
runs/<date>/statements/<slice>.jsonl
runs/<date>/pieces.jsonl        id, title, statements, kind left
runs/<date>/dropped.jsonl       statement or piece, reason
runs/<date>/checks/<piece>.json     first and second answer, evidence
runs/<date>/changes.json        for card revise
```

- Ids are made from the source and position of the first statement, so a rerun gives the same ones.
- Files are written whole beside the target and renamed: a dead agent leaves a full file or none.
- Folder mode 0700. Nothing under it is ever copied into a repository, the board or the hub.

Commands, in `commands/pipeline.ts`, rules in `pipeline/rules/`:

| Command | Does |
|---|---|
| `pipeline start [--since D] [--until D]` | Continues an open run, else starts one from the cutoff. Prints what is left to do, per step |
| `pipeline check` | Counts: statements without a piece, pieces without two answers, answers whose evidence doesn't hold, slices not read to the end. Fails while any is above 0 |
| `pipeline finish` | Only after a clean check: writes the cutoffs of sources that were read, and the decisions |

`start` and `check` only look at the board: list them in `onlyLooks`.

**Evidence that a tool can repeat** is repeated by `check`: a quoted line is in that file, a commit is on the default branch, a "not there" search still finds nothing. Whether work is live comes from `work-kinds`' live rule.

## The project's file
`docs/specs/_playbook/pipeline.md`, read by name. In a public repository it goes to the run folder as `rules.md` instead. Sections, all free text for the agent: *Sources* (what, how to open, what to skip) · *Customers* (current, former, prospects) · *How to check what is live* · *Standing rules* · *Not ours to do*. The plugin knows none of it.

Public or not: `gh repo view --json visibility`. Unknown counts as public.

## The mode's text
`pipeline.md` (steps, stops, message), and for agents `pipeline-reader.md` and `pipeline-checker.md`, each under 120 lines with the file format they write. Slices: at most 6 calls, or 40 mail threads, or one long chat's period. Host limits decide how many run at once; Sonnet-class agents do for reading and checking, the main session groups, matches and ranks. Codex runs the same steps with its own agents.

Statement kinds: said to work · promised · asked · complained · admitted missing. Checks answer with `works`, `partly` or `missing`, plus what is left by the five kinds. "Works" needs evidence newer than the last report of the problem.

## Tests
Pure: P0 limit, near titles, versions, coverage counts, stable ids, cutoffs. `card-command` for revise, `workflow-parity` for the mode. No test reads a real mailbox.
