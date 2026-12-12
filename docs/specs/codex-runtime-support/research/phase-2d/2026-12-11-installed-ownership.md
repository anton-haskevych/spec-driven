# Installed ownership and handoff checks

The private integration at `a563206` used the version label 2.82.0 and revision `sha256:6d6a191994be9988e14304dd111c8fd9624bf5b66d7182f4e285aa97ac20c5e2`. It differs from published 2.82.0. Both isolated installations matched their archive of 2,058 files. The Codex installer exposed 18 skills and four untrusted hooks. No test changed trust or personal settings. Tests used real sessions, private entry functions, explicit package selection and a disposable local Git origin. The no-PR lookup was controlled.

## Race and worktrees

1. A fresh disposable repository rejected activation without restart confirmation and with the wrong revision. The one-time confirmation was accepted after the older test work had drained.
2. Claude Code and Codex competed for one phase. Claude acquired it. Codex observed a held lease, took a fresh preview and explicitly took over. Claude could not release the new reservation. Codex verified the changed holder and generation and released the claim. Rollback failed while the project was occupied, then succeeded after release and session cleanup.
3. On macOS a separate test created a new managed workspace and reused the returned physical path. The test committed and published an empty change to the disposable origin. A real Codex session completed one turn in that workspace. The controller archived it and checked that the native loaded list no longer contained it.
4. The harness held the response from the final Git origin query, restored that same session and checked its original turn and cwd. Cleanup refused because the workspace was occupied. Both the worktree and branch retained the published head. After verified archive and drain, the positive control removed only that worktree and its branch. The test writer contract then rolled back.

This run used the physical directory receipt and packed-ref checks. It establishes the installed race scenario for fresh managed paths. It does not make an old unknown directory eligible for deletion. A subsequent two-clone regression required a final origin comparison after the last asynchronous session refresh. Revalidate with the actual release before enabling shared ownership.

## File-backed daily cycle

Codex selected the execute alias for a new phase in an existing file plan on the published branch. The selector checked the native root and active turn. The entry returned the selected phase's current execution context, registered the session and held its mirrored claim. The checked note writer accepted the successful entry and published through the scoped handoff.

Claude read the note, synchronized matching documents with a temporary reservation and released it. Orientation stopped before execution. A separate confirmation in the original Claude session registered it and produced the next handoff. A new Codex session repeated the sequence, including a check of the exact earlier orientation turn. All three notes passed the managed edit guard. Both branch and main contained the last note, with no claim or stale registration. Clean rollback passed.

The controller supplied an explicit fixture decision for confirmation. This does not prove automatic selection, human approval provenance, native feedback or protection of arbitrary shell edits. The [joined trial](../phase-2f/2026-12-11-installed-handoffs.md) used a different package.

## Discovery and remaining scope

The native skill list included system entries prefixed with the plugin name despite having no plugin ID. Replaying the captured listing against the corrected reader accepted the real package and still rejected a shadowed skill name or path. This correction and the later rollback checks need verification in a combined build. Public shared writes remain disabled.
