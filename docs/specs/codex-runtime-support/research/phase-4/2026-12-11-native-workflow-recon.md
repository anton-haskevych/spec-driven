# Phase 4 native workflow recon · 2026-12-11

Two concurrent read-only explorers traced the invocation and effects paths. One wave covered both. Paths below are relative to skills/spec/tools unless stated.

## Entry and reuse

- ../SKILL.md:32–62 and ../../spec-execute/SKILL.md:8–10 leave a literal Claude placeholder on the fallback path. codex.ts:12–33 has the actual string and positionals. Reuse context/request.ts:9–52 for both endpoints, punctuation, phase forms and names that look like chunks. runtime/codex/candidate.ts:12–19,36–53 hashes discovered aliases but cannot detect one already absent.
- runtime/codex/entry.ts:44–71,92–127,150–175 checks checkout twice and keeps the request outside the resume pack. runtime/workflow-capabilities.ts:3–35 loses the mode, even though spec.ts:96–103 repeats its check. Status can reach tick. commands/gates.ts:9–20 can resolve another target.
- commands/context.ts:94–112,151–157 only forwards workflow and phase playbook to execution. context/packs.ts:42–59 picks the first ready phase even for named orientation. Reuse playbook/playbooks.ts:38–47, core/taxonomy.ts:9–13, context/references.ts:10–20 and the existing scoped ledger.
- context/packs.ts:87–101, context/board-lines.ts:21–30 and doctor/joined.ts:24–25 generate managed follow-ups. Project text can itself contain commands. Compare the profile-specific recall and park precedents at context/packs.ts:149–161 and plan/file-writer.ts:34.

## Testability

tests/request.test.ts:4–49 and tests/skill-wiring.test.ts:14–42 pin Claude grammar and delegation. tests/context-rendering.test.ts:8–32 and tests/context-fixture.ts:11–27 give pure and disk fixtures. tests/codex-candidate.test.ts:10–17 copies source. The socket harness at tests/codex-packaged-entry.git.test.ts:18–73 observes native calls but is private in a 228-line file. tests/codex-entry.git.test.ts has 245 lines. Avoid growing either beyond 249 lines. Split CLI parsing from process orchestration. Missing fixtures include a conflicting mode, non-first target with overrides and wrong loaded root. Installed behavior remains a separate check.
