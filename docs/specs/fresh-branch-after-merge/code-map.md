# Code Map — Fresh Branch After Merge

Load-bearing files this spec depends on or introduces. Only list files a new agent
needs to know exist to navigate the code — not every file that's touched.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/core/contains-commit.ts` | `contains`, and `provenIn`: does this commit have the merge, without the network | 1 |
| `skills/spec/tools/trees/restart-merged.ts` | Starts a merged branch again from main | 2 |
| `skills/spec/tools/pr/after-merge.ts` | Where the work goes on after a merge: this branch, the crew's next one or another | 2 |
| `skills/spec/tools/core/merge-commits.ts` | The join and the merge built next to a checkout | 2 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/publish/branch-rules.ts` | `pullOf` and `whyCommitsStay`: when a branch takes commits | |
| `skills/spec/tools/trees/place.ts` | Order of fetch, occupants and move | |
| `skills/spec/tools/commands/crew/in-its-name.ts` | `closed` for cloud workers | |
| `skills/spec/tools/commands/crew/cloud-objection.ts` | Refuses a cloud start before a folder is placed | |
| `skills/spec/tools/plan/delivery-history.ts` | `shipment`: what a merged PR carried | |
| `skills/spec/tools/plan/spec-prs.ts` | `SpecPrs`: PR documents with the time of each merge, for whoever tells new work from shipped work | 3 |
| `skills/spec/tools/pr/actions/next-pr.ts` | `sinceMerged`, and why a merged branch gets no next PR yet | 3 |
| `skills/spec/tools/tests/simulator/folders.ts` | Calls a push to a merged branch wrong | |

## External references

-
