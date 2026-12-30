# Code map for knowledge preservation

Record the files a fresh agent needs to navigate the implementation.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/tests/fixtures/public-catalog/` | Fictional project: conversation, files, finished plan, answers for the judge only | 2 |
| `skills/spec/tools/tests/public-catalog.test.ts` | Keeps that plan valid | 2 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/{prep,create}.md` | Capture, compare and move the facts. Close to the size limit | `decision-stub-guide-carries-the-facts` |
| `skills/spec/references/templates.md` | The list of requests and the opening paragraph of a phase | `decision-stub-guide-carries-the-facts` |
| `skills/spec/tools/tests/workflow-parity.test.ts` | Order of the steps in each guide, and the size limit | |

## External references

- [Starting points and acceptance exercise](technical.md)
