# Tools extraction, phase 1

## The seam

One wave traced readers and checks at 98b82565. The Claude interpolation in skills/spec/SKILL.md:28–55 and Codex routing in skills/spec/tools/runtime/codex/entry.ts:12–22 select different reads. A completed status passes through. A review gets its mode, taxonomy and bindings. The main guide costs both hosts 105,465 bytes, including 39,036 at SKILL.md:119–153.

The 30 topics cover hooks, packs, playbooks, writers, remote operations, launches, crew, lists, board, finish, page, spec fields, questions, cards, claims, edits, trees, record, join, sessions and doctor. Trace existing topic readers at SKILL.md:117,195,255,276,511,601, prep.md:35, create.md:9, execute.md:39, status.md:15 and oversee-crew.md:174. Review registers at review.md:17. Keep B's launch decisions and menu. Preserve the edit-set instruction at SKILL.md:152 and registration recovery in each caller.

## Reuse

Under skills/spec/tools, runtime/package/candidate.ts:15–35 seeds the required assets before discovery. tests/codex-candidate.test.ts:84–104 already removes and restores them. tests/workflow-parity.test.ts:90–120 checks entry scripts. tests/commands-table.test.ts:7–32 checks dispatcher names and phase actions. Both inspect only the top level. Bun.markdown.render supports structural links and headings. Check the published anchors against tests/skill-startup.test.ts:7–17.

## Testing estimate

Start with bun test ./skills/spec/tools/tests/phase-tests.test.ts. In the existing Set/Map fixture pass a nested guide path absent from the import index. Expect the guide checks, currently an empty array at scripts/phase-tests.ts:7–16. Add an edited unit and expect both sets. The CLI already sees deletions and new files at lines 23–26. No Git fixture needed. Keep test selection pure. The largest named TypeScript file is workflow-parity.test.ts at 191 lines. Separate Markdown discovery from parsing. Exclude the frozen test fixture in tools/tests.
