# Phase 8: persona council on the plan (2026-12-23)

Scope: two instruction files moved from one person's machine to every host. The risk is an agent that claims proof it doesn't have.
Council: a prompt engineer (triggers, hosts, the whole path from words to result), a QA lead (honest evidence, secrets, what the
tests miss), Linus Torvalds as maintainer (needless text, one home per fact, clean layers).
Inputs: the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Prompt engineer | QA lead | Maintainer |
|---|---|---|---|
| Whole design | ship, amend | ship, amend | sound, amend |
| No browser | needs a "Not proven" verdict | same, with a chip | say so first |
| No page tool | the reply must stand alone | same | same |
| `widen-then-cut` trigger | limit in the description | same | same |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| Fourth verdict **Not proven** in `proof-showcase` and its template. A screen claim passes only with a screenshot from this run | all but the maintainer; otherwise a request result becomes a green tile |
| With no page tool the reply carries verdicts, requests, gaps, and says if the screenshots will be lost. Replaces "hand over the local page" | all three; a cloud disk is gone afterwards |
| Any browser counts, the project's own Playwright too. Look before saying there is none | QA lead, prompt engineer |
| Test accounts and made-up data only. Look through every screenshot and request before publishing | QA lead; the source publishes request bodies |
| `proof-showcase` description: changes people see in a browser | prompt engineer |
| `widen-then-cut` description: not inside a running `/spec` mode unless the user asks for it | all three; a body line is read too late |
| Quick pass: when the request was to make the change, go on and make it | prompt engineer; "stop" would swallow a plain fix with nobody there |
| Drop "inside `/spec prep` the quick pass is how Frame and Align are done" | maintainer, prompt engineer; checked, `prep.md` never mentions it |
| Step 6 says how to call the council: default mode, facts, no proposal, each seat brings its own options | prompt engineer; checked, the default brief asks for a proposal |
| Step 9 has the same fallback as above when there is no page tool | QA lead, prompt engineer |
| Mantine, `evaluate_script` and the Artifact call's field names go | maintainer; one project's and one tool's details |
| Two trials with fresh agents on the branch's files: proof without a browser, and a plain one-line fix | all three; no test can show this |

## Not adopted, and why

- **Cut the worked examples, "never ask who the reader is" and the agent test in step 8** (maintainer): this is Anton's way of
  working and needs nothing from his machine. The phase shares his skill, it doesn't rewrite it.
- **Drop the web fonts from the template** (maintainer): the fallbacks are already there and the look stays the same.
- **New test lines for the council link and the template** (maintainer): they would pin wording, and an edited test file makes
  `verify` skip the two tests that matter here (`scripts/phase-tests.ts:9-13`).
