# Phase 8 preflight: two shared skills (2026-12-23)

## Findings that change the plan

1. "Copy them" is not enough. The phase lists two folders and the README, but `candidate.ts:23` and `workflow-parity.md:96-106`
   must name each skill or two existing tests fail.
2. "They hold no personal paths" is true, but the page template is a real CRM test run (T:53-121) and PS:38-40 speaks of dance
   passes. `AGENTS.md:9` rules that out here.
3. `widen-then-cut` step 4 calls `explore-waves`, which refuses it (`explore-waves/SKILL.md:18`).
4. The quick pass can fire inside a running phase and stop it (W:64).

## Canon against this unit

House idiom first: skills call each other as `spec-driven:<name>` with a linked file for Codex (`execute.md:81`). One home per
fact: the template owns the page's look, SKILL.md owns what goes in it. No TypeScript logic changes, so Clean Architecture, SOLID
and DDD passes are skipped. Guard check: the candidate test does observe a missing skill (tried with a probe folder). It does not
observe a missing template, so the template goes in `REQUIRED` as `persona-council`'s references do (`candidate.ts:24`).

## Amendments

1. Add both skills and `skills/proof-showcase/references/page-template.html` to `REQUIRED`. Add one parity row.
2. `proof-showcase`: a short "What this needs" near the top. A browser tool that clicks and takes screenshots: any will do. With none,
   say so first, prove what the server and tests can show, and mark every screen claim as not proven. A page tool: with none, hand
   over the local page.
3. Same skill: neutral examples, any gitignored folder, screenshots saved in `shots/` beside the page so it also opens locally.
4. Template: same CSS and section shapes, a neutral example, doctype and charset.
5. `widen-then-cut`: `spec-driven:persona-council` with the Codex link, plain read-only explorers in step 4, and one line that
   says it doesn't run inside a phase `/spec execute` already works on.
6. README: two table rows, nothing else.

## Defaults applied

- The worked examples in `widen-then-cut` stay: they teach by contrast and need no project knowledge.
- No `agents/openai.yaml` for either: only `explore-waves` has one.

## Forks for you

None.
