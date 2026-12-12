# Installed joined-spec pickup in both directions

Both hosts retrieved the other host’s published note in fresh sessions. Each test used real host processes, a disposable local bare origin, isolated plugin catalogs and scripted approvals scoped to that project. The PR reader reported no open PR. These were separate private builds. Each carried the 2.85.0 version label, so compare executable revisions with the [public build](../phase-2d/2026-12-12-release-2.85.0.md).

| Commit | Executable revision | Observed outcome |
|---|---|---|
| `49feebec` | `sha256:870014580f14b79d9a69050a84a78af162986cc14891339c9a087a19b2a0c270` | Codex resumed a joined phase and handed it to Claude. |
| `fcc2c09b` | `sha256:f38757579cf94214c428f94490ebfa8828dcf0c024b42658f1d5a2a28b66ea7a` | Codex executed directly, completed one task and handed off the next. |
| `61d67cae` | `sha256:e9e8676e050a534943490b7106c76e17d84226d3830c52cf8f6dcc35412eda6a` | A replacement pair recovered the first project and rolled back after drain. |
| `bbc6e624` | `sha256:494a04a97334d0b6fdab43957cd3615ad7535382b240ce26c424d2e7dc9d5260` | Codex joined an existing file plan and edited an open task. Claude read v2. |
| `d4847b13` | `sha256:13a821786aa7841547719612107c24427178953a7a92e7611b03e4290118e408` | Claude published a joined note and Codex read it in a fresh session. |

## What the receiver saw

- **Codex to Claude.** A selected resume request read the prior note without changing shared refs. The next turn confirmed the exact target. The claim on origin and board registration belonged to the same Codex session. A separate handoff preview and reply published the note with that actor. Claude read it at Stage A and stopped before editing.
- **Direct execution.** The explicit execute alias claimed a joined phase. The update preview named the first task and its evidence. After confirmation the second task remained open. Claude displayed WIP (1/2), the exact handoff note and the second task as next. Neither code branch moved.
- **Claude to Codex.** A single Claude process performed orientation, confirmed pickup, and approved publication in separate turns. The controller supplied fixture approvals after checking the actual session, original target, package and destination. The board attributed the note to Claude. A new Codex session selected the resume alias and recovered that exact note from the board. Both senders released their claims and registrations. No pending queue entries remained.

## Recovery and plan changes

The first finished handoff left six local receipts. Recovery initially refused after both old packages disappeared. The new pair verified the original entry, claim, note and session deletion against the published tips. A separate confirmation changed the local generation. The archived bytes matched all six original checksums. A redundant import in the QA preloader consumed stdin on the first read. After correcting the harness, Claude displayed the original note. Rollback after drain restored ordinary Claude status without changing any remote ref.

The native join trial exposed a daemon path that was a symbolic link to a Unix socket. A direct socket check rejected the preview before any publication. The corrected adapter pins the link and selected socket separately. The successful join moved only the progress banner on main. A separate edit advanced the plan from v1 to v2. Claude showed the new task, the untouched second task and the writer. Archiving the test session left its board stamp. Verify end by the original caller before archive. Never infer permission to end another session from absence.

## Remaining acceptance

Test the combined release, both file documentation policies, different phases on one machine, interrupted publication, recovery after later board edits, live feedback, and normal skill dispatch with genuine approvals. Keep shared Codex writing off. The controller’s private adapters and scripted approvals establish only the tested behavior.
