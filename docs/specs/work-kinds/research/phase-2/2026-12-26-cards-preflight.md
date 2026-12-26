## Findings that change the plan

At ab7f76a2, commands/card/add.ts:62 copies tags and commands/card/edit.ts:26 captures a version even for a single field. First test an actual add with --work and read the stored card. The flag parser lacks work, so no such card will appear.
cards/load.ts:35 already checks touched documents via cards/check.ts:19. Report bad combinations there while keeping card-doc reads permissive.

## Caller trace and ownership

commands/card/send.ts:31 saves an intent. plan/intents.ts:44 decodes it again. cards/intents.ts:38 reconstructs update and drops extra keys. Keep work out of fields and give edits a distinct command, including recognition in close/board.ts:40. Share final tag validation in cards/work-tag.ts. Recompute removal from the current card at replay through cards/tags.ts:38 for unversioned work alone. For mixed or versioned edits build one guarded patch in cards/plans.ts:99.

## Amendments

1. Validate add, tag changes and load without hiding old cards. Exercise concurrent tags, closed cards and stale versions.
2. Resolve open coverage from the same plans as commands/card/list.ts:16. Keep derivation pure and independent of storage.
3. Filter reserved names before both grouping and untagged detection in cards/list.ts:35. Return work beside the raw card and show invalid names. Keep release policy unchanged.

## Defaults applied

Use distinct kinds on the row. Keep legacy conflicts visible until explicitly repaired. Phase 5 owns page presentation.

## Forks

None identified.
