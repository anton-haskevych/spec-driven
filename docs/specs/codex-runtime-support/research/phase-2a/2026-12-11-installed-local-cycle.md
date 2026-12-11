# Phase 2a installed acceptance · 2026-12-11

**Passed in two independent Codex sessions on CLI and app-server 0.177.1.** This covers the named, isolated local workflow. Shared ownership, publication, automatic hook feedback and managed launches remain outside this result.

## Package and isolation

The controller archived clean source `33b1a86a262515fa282afb3f97828e6ebc7aa5a7` into a temporary local marketplace and used the native plugin installer. All 1,726 tracked files matched the installed bytes. Forced skill discovery found both installations. Each model turn that started a session explicitly selected the candidate skill by full path.

| Observation | Evidence |
|---|---|
| Installed root | `/Users/antonhaskevych/.codex/plugins/cache/codex-runtime-support-2a-33b1a86/spec-driven/2.70.4` |
| Expected and observed revision | `sha256:20e2a025253d4bdb27204f7f0789e30c57739b705e8c6f77cfac11edaf8da3cc` |
| Default installation | 2.70.4, `sha256:a360223b13fb7b110dd62aa18a16a55e3d844d5c0357606e6f3963db0f03e593` |
| Native defaults | Bun 1.4.4, configured gpt-6.3-astra, approval never, dangerFullAccess, normal home `/Users/antonhaskevych/.codex` |
| Source | `codex/configured-local-daemon` via `/Users/antonhaskevych/.codex/app-server-control/app-server-control.sock` |
| Pilot | `/Users/antonhaskevych/claude-worktrees/spec-driven/codex-runtime-support-2a-acceptance`, branch `acceptance/phase-2a` |
| Managed checkout | `/Users/antonhaskevych/IdeaProjects/claude-plugins/spec-driven` |

Each checkout had its own .git common directory. The pilot started at the candidate commit with one worktree, clean status and no remotes. It was absent from the original worktree list. All five frozen legacy-reader tests passed, including the linked-tree control and the source hash check against the [manifest](../../../../../skills/spec/tools/tests/fixtures/runtime-2.51.0/manifest.json).

## Execute, update and handoff

Native thread `01a2670e-2fab-7c02-93fc-c38b7ff397ec`, turn `01a2670e-655d-7e01-903c-7c353bb4590f`, bootstrapped `execute codex-runtime-support 2a` through the installed helper. Discovery verified its ID and pilot cwd in one page with five loaded threads. During concurrent recon it reported seven. Native children `01a2670f-1bbe-7b43-aec5-7588d010f3e3` and `01a2670f-2acb-7311-a95f-0f4bc79eb026` had matching spawn parents and copied-history IDs.

The installed entry ran explicit lessons recall and doctor. A heading-only temporary ledger file produced `ledger entry has no frontmatter (needs kind, applies-to, created)`. After correction the same check returned `doctor: clean (1 file)`. The session removed the probe and obtained `doctor: clean (1 spec)`. Requests for update and handoff retained their modes and exact target.

Test commit `22881315f618a229bc387781b297c47dbbe1fad4` covers a complete 200-thread scan and refusal before reading ID 201 with the initiating thread already observed. All 200 healthy rows remain. After isolating temporary test projects from inherited settings, 2,108 fast tests passed. The clean local handoff was `fd7071d45e672ceca95ff10e5034a0c40a7ba1ad`. Native enumeration confirmed zero loaded sessions in the pilot after the completed first session and its remaining children were archived.

## Independent pickup

Thread `01a26714-55d3-7ef1-a410-76b70d6b865e` was a new root with no parent or fork. It received the installed path, expected revision, checkout roots, target, handoff hash and resume instructions. It independently verified the same candidate and clean handoff HEAD, with five threads on one page and no competing occupant.

1. Turn `01a26714-6e8f-7572-874d-79ccb3fc5688` ran `resume codex-runtime-support 2a`, reported persisted status and ended at Stage A. The controller observed a completed turn, idle thread, unchanged HEAD and no Stage B request.
2. The controller sent separate confirmation for Stage B only. Turn `01a26715-739c-7673-9565-6b1a5f56030c` kept the resume request and loaded `-- context execute codex-runtime-support 2a`. It recovered the tests, checks and pending work from the committed context. Installed recall and both doctor checks passed. Only its evidence file changed in `bdf9101cb05ce17794db1bcf30fd79f091f7631b`. No next chunk ran.

The controller verified the two completed turns, identical candidate revisions, untouched pilot phase and PR gates and clean status. It archived the completed successor and confirmed no pilot occupant remained. The pilot retains both immutable session reports under this spec's research/phase-2a directory. Local controller receipts are in `~/Downloads/codex-runtime-support-2a-33b1a86/evidence/`.

## Verification and restoration

The source branch retained the two regression tests in `220e41d`. The first full suite exposed a Git race test whose competing process inherited the Codex host and hit the legacy CLI refusal. Test-only commit `04358f5` exercises the same join command in both disposable clones and checks the competing process exit code. Neither change alters packaged runtime bytes.

The full rerun passed 2,643 tests across 355 files with zero failures. The single skipped assertion checks the fast tier's Git tripwire and ran in the separate 2,108-test fast suite. Typecheck, the 25-test focused rerun, installed doctor and graph checks passed.

The controller used native removal for the temporary plugin and marketplace. All 33 previously installed plugins matched their original IDs, enabled state, local versions and sources. All eight marketplace records matched. The host automatically added a trust entry for the new pilot on thread startup. The controller removed only that new entry after both sessions ended and verified the configured model, approval policy, sandbox and existing checkout trust. The default installation retained its original revision and version gate. No release, push or permanent rollout occurred.
