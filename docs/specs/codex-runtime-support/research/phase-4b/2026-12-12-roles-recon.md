# Role resolution and recovery recon · 2026-12-12

Rank 28/36 · 4b · J · local source only · 032416c5. Two concurrent read-only Codex explorers, runtime_recon and test_recon. Both returned. One phase-exec wave settled the questions. No tests during recon. Paths relative to skills/spec/tools.

## Seam

- runtime/codex/personas.ts:6–48 selects TOML, project Markdown, bundled Markdown. entry.ts:218–222 binds seven for prep and five for review. candidate.ts:40–47 already requires the two execution skills. workflow-parity.md:64–68 distinguishes recon and preflight from named specialists.
- review-panel-prompts.ts:95–121 reads canonical prompts. review-assignment.ts:40–47,99–111 builds commands and checks the child against reserved IDs. reviewer-receipts.ts:42–94 already validates owner, author, role paths, duplicate seats and observed outcomes. pickup.ts:45–100 handles competing sessions and alias paths.
- author-review-assignments.ts:46–108 uses sent attempts and parent events to discover missing history. review-delivery.ts:22–98 and reviewer-receipts-native.ts:37–59,136–160 bind completed turns and recheck. review-entry.ts:173–185 only offers unsent tasks. No authority follows from an unloaded report.

## Reuse

- Both explorers found working recovery machinery. Reuse Bun.TOML.parse, reviewerKey, fixtureObserver, panelFixture and cycleHost. tests/codex-review-pickup.test.ts:96–147 already injects occupation and checks launch refusal.
- Verified clean e051946b810ffc36d61462bfea69f90fbc2838d7 on eb1aed0310da3a88247014bbfaa16beea1549011 against paused WORK.md:34 and inventory.json:35–45. Four test preimages identical, three additions absent. Recover the marker, exact override, pin, missing, interrupted and late evidence once. Exclude historical CLI, installation and live acceptance.

## Testing estimate

First test in tests/review-override.test.ts with createTree and a TOML date in developer_instructions. Run bun run test:fast ./skills/spec/tools/tests/review-override.test.ts and expect review binding to refuse it. core/frontmatter.ts:36–40 coerces Date. Test normalized author and saved child collisions at assignmentCommand separately.

tests/author-review-cycle.ts:100–258 already verifies eight retained reports and nine after late arrival. The 258-line file and long reviewCases need a split before extension. tests/author-review-cycle-host.ts:54–85 has separate loaded-list and observation paths. Only its RPC knows about eviction. Use injected observations and recorded commands. Avoid extending the long subprocess cases in planning-review-cases.ts:15–165. Use only the existing exact private author case at tests/pilot-workspace.git.test.ts:79 for fresh real Git. Batch requests are not evidence of simultaneous completions.
