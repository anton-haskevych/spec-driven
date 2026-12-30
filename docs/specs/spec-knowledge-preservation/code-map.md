# Code map for knowledge preservation

Record the files a fresh agent needs to navigate the implementation.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/plan/requested.ts` | Reads the requests of a guide and compares them with tasks. Pure | 1 |
| `skills/spec/tools/plan/requested-guide.ts` | What a spec asks for, from this checkout, main and where they parted | 1 |
| `skills/spec/tools/doctor/requested.ts` | Gaps, unreadable lines and unknown coverage | 1 |
| `skills/spec/tools/tests/requested-coverage.test.ts` | Concurrent edits, delayed sending, old checkouts, transfers | 1 |
| `skills/spec/tools/tests/fixtures/public-catalog/` | Fictional project: conversation, files, finished plan, answers for the judge only | 2 |
| `skills/spec/tools/tests/public-catalog.test.ts` | Keeps that plan valid | 2 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/plan/ops/task.ts` | The only single edit that can lose a request | decision-coverage-replay |
| `skills/spec/tools/plan/revision/decision.ts` | Refuses a lost request or a label two specs use, at preview, save and send | decision-coverage-replay |
| `skills/spec/tools/plan/revision/save-here.ts` | Reads the guides again and notes what was promised | decision-coverage-replay |
| `skills/spec/tools/record/change-kinds.ts` | `taskCovered` and `reviseCovered`, which older versions leave waiting | decision-coverage-replay |
| `skills/spec/{prep,create}.md` | Capture, compare and move the facts. Close to the size limit | `decision-stub-guide-carries-the-facts` |
| `skills/spec/references/templates.md` | Declaration form and the opening paragraph of a phase | `decision-stub-guide-carries-the-facts` |
| `skills/spec/tools/tests/workflow-parity.test.ts` | Order of the steps in each guide, and the size limit | |

## External references

- [Starting points and acceptance exercise](technical.md)
