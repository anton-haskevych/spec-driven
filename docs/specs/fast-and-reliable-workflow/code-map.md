# Code Map — Fast and reliable parallel work

See [technical boundaries](technical.md) for the starting points. Record the files that carry the behavior as each change lands.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/workspaces/plan-changes.ts` | Resolves historical and current plan paths and shares immutable Git comparisons within one operation. | phase 2 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/plan/join-copies.ts` | Resolves the surviving copy and loads the branch point or a confirmed landed head. | |
| `skills/spec/tools/plan/join-tasks.ts` | Distinguishes inherited ticks from fresh evidence for both join and validation. | |
| `skills/spec/tools/commands/join-tidy.ts` | Plans cleanup before checking the proposed files with local and remote holders. | |

## External references

[Project gates](../_playbook/gates.md)
