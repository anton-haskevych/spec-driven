# Phase 8: persona council on the plan (2027-01-01)

Scope: two static guards against a cost that came back unseen, and no change of behavior. Council: Nicholas Zakas (what a lint rule can see, false alarms), John Ousterhout (could a type make the mistake impossible), Kent Beck (does it go red for the real regression), Linus Torvalds (needless machinery). Standing questions: coherence, layers, clean architecture — Ousterhout. Smells — Zakas. Clean code — Beck. Maintainability — Torvalds.
Inputs: the recon and preflight notes beside this file. Opinions only. Beck ran `one-settle.test.ts` on a changed copy, Ousterhout a small model with `bun check`.

## Verdicts

| Question | Zakas | Ousterhout | Beck | Torvalds |
|---|---|---|---|---|
| Two rules in two files | keep | keep | keep | keep |
| Exact numbers in rule 1 | files only | files only | files only | files only |
| `publish/` in rule 1 | free | free, with `core/` and `record/` | free | free |
| Rule 2 follows names | only what is called | not at all, a type instead | as planned, and `.asking` | bounded |
| New type | no | yes, on what the plan returns | no | no |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| A plan made with asking evidence has another return type, `AskingPlan`, and a board write doesn't take it. `mergeProofPlan`, `prSyncPlan` and `continuePlan` are overloaded. Kept evidence gives a `RecordPlan` | Ousterhout. Checked: on `origin/main` the writer that caused the incident (`sync/older-merges.ts:27`) gets its evidence as a parameter, and a rule inside one file is blind to it. The others refused a parameter type, because `record-seen-prs.ts:34` runs such a plan once before the write. A return type allows that |
| `kept` has a marked `isAncestor` too | Beck: with `asking` for `kept` at `record-seen-prs.ts:43`, `one-settle.test.ts` stays green. Now it doesn't compile |
| One named way around it for a command that somebody waits for. The lint rule names its callers | Ousterhout. Exact numbers stay here: two files |
| Rule 2 only looks for Git, a runner or something that goes out inside the plan, and in local functions that it calls. A name that is only mentioned was read before | Zakas, Torvalds, Ousterhout. Following every name would flag what was gathered before the write, which is the cure |
| Rule 1 lists files, each with its question. A new one fails, and one that no longer asks fails | All four. The numbers would be raised without a thought |
| `core/`, `publish/` and `record/` may ask about commits. The helpers about merged work are caught there too. `sync/` isn't free | All four for `publish/`, Ousterhout for the others |
| The message has two ways out: merged work has an owner, another question is added with its words | All four |
| Helpers are matched by name and module, with an alias, `import *` and a re-export. Words by their beginning, also in a template | Zakas, Beck |
| Examples that have to pass: a type import, a new file in `publish/`, facts read before the write, `.kept`, `stampedBy(git, …)`, a Git in the port beside the plan | All four |

## Not adopted, and why

- **Drop `--merged` and `--contains`** (Torvalds) — `git branch --merged` is the plain way to ask this, and with `publish/` free nothing in the code trips over it.
- **Count calls of `.asking` inside a plan** (Beck, Torvalds) — the type does it, also through a helper.
- **Merge the two `containsCommit`** — they differ when Git fails on equal commits. Another change.
- **Follow evidence across files** — the type does it.

Limits, stated in the rule: `rev-list --not`, a comparison with plain `merge-base`, and what reaches a plan as a function from elsewhere (`plan/revision/save.ts` gets `prepare` that way).

## Forks for you

None.
