# Phase 3 — What we said against what is true

**Goal:** The mode reads the sources, groups what was said and checks every piece twice.

**Outcome:** You ask for a review of a period and get every promise, request and claim checked against what customers can really use.

**Files to touch:**
- skills/spec/{pipeline,pipeline-reader,pipeline-checker}.md (new)
- skills/spec/tools/context/request.ts
- skills/spec-pipeline/ (new)
- skills/spec/SKILL.md

## Implementation guidance

Take the structure of CRM's `BRIEF-extract.md` and `verify/BRIEF.md`, never their names, words or examples: this repo is public and the plugin knows no domain. Steps 1 to 5 of the flow. The scope message is information, not a question, unless the period is missing. Agents save as they go. The parity row goes in with the last commit before the PR.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
