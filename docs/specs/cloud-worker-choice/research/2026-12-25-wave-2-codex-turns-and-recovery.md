---
date: 2026-12-25
wave: 2
lens: implementation
slug: codex-turns-and-recovery
brief: product-brief.md
---

# Codex turns and recovery

*Source of record. Preserve this snapshot for spec creation.* Plugin paths start in `skills/spec/tools/`. Checked the installed Homebrew Codex 0.180.0 help for exec and resume and the matching OpenAI release source. No cloud submission or changes to crews.

## Verified

### What the CLI actually does

| Step | Evidence in OpenAI Codex 0.180.0 | Implication |
|---|---|---|
| Choose a machine | [remote.rs 122–148](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/exec/src/remote.rs#L122-L148) and [cloud_project.rs 7–45](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-client/src/cloud_backend/cloud_project.rs#L7-L45) select a saved ID with `--env` or derive a GitHub project from origin for new chats. | Project selection does not establish which published setup is ready. Keep personal environment IDs out of tracked settings. Verify the requested repository and phase branch before a worker writes. |
| Start | `codex exec --cloud --json` with prompt on stdin. [cloud_options.rs 27–81](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/utils/cli/src/cloud_options.rs#L27-L81) rejects local permission overrides including auto-review, profile and worktree options. [remote.rs 88–119](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/exec/src/remote.rs#L88-L119) rules out local trust, remote pairing and output schema. | Use the cloud session's own permissions. No copied credentials or local sandbox overrides. |
| Keep identity | [remote.rs 246–352](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/exec/src/remote.rs#L246-L352) prints the thread before submitting the turn. Submission errors may include a message ID. [JSON events 736–838,863–867](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/exec/src/event_processor_with_jsonl_output.rs#L736-L867) distinguish thread start, turn start and outcomes. | Save the provider and thread early. A thread is insufficient evidence of an accepted assignment. After an ambiguous send, reconcile that attempt with the branch. Never issue a second start on a timeout alone. |
| Answer | [remote.rs 164–180,248–295](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/exec/src/remote.rs#L248-L295) resumes a UUID and refuses an active turn. [cloud_options.rs 63–69](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/utils/cli/src/cloud_options.rs#L63-L69) preserves saved environment and model. | `codex exec resume --cloud --json <uuid> -` for an idle thread. Keep the numbered answer pending on busy or uncertain response. A branch question must let the turn finish. Never start a different thread to answer. |
| Stop | [exec 1662–1684](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/exec/src/lib.rs#L1662-L1684) and [cloud requests 332–340](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-client/src/cloud_backend/requests.rs#L332-L340) target the current attached turn on interrupt. [exec 1833–1847](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/exec/src/lib.rs#L1833-L1847) can exit on disconnect or cloud approval wait. | Preserve the difference between requesting stop, ending crew tracking and confirming a remote turn ended. A provider approval prompt can require attention outside the ordinary crew question flow. |

### Why an ordinary runner cannot just replace Claude

- `core/run.ts:76–141` waits for completion and loses partial output on timeout. `core/run-in-terminal.ts:26–59` terminates the child when its pattern matches. `runtime/codex/own-server.ts:13–39` splits streamed lines but owns and kills a local server. None gives an early receipt and continuing control over a long turn. The local worker requires a local skill and cwd (`runtime/codex/worker-start.ts:9–54`). The ledger's `gotcha-a-codex-thread-has-one-writer.md` concerns local threads.
- `runtime/gated-send.ts:5–17` and `crew/actions/launch.ts:59–87` protect the send. CLI identity arrives after issue, so retain partial evidence separately from confirmed acceptance. Keep the provider's thread binding local and authoritative. An arbitrary session trailer on a branch must not redirect a follow-up to another thread.
- `commands/crew/background-ticks.ts:25–44,78–92` detaches the coordinator with ignored output and caps each tick at five minutes. `core/background-env.ts:1–7` keeps Claude's profile directory but drops CODEX_HOME. Check nonstandard homes across foreground and refill, with no session impersonation or secrets copied into crew state.

### Recovery and mixed versions

- `commands/crew/tick-crew.ts:69–106,119–138` and `crew/actions/tick.ts:33–40` choose starts before reporting. `crew/rules/cloud-places.ts:14–28,69–76` allows ordinary overflow, prefers local after pre-send withdrawal and selects local only on a sent failure, silence or explicit return. `commands/crew/crew-board.ts:126–159,172–175` bypasses placement with no standing count. A refused named start may have no worker row. Exercise the next foreground and detached ticks, including zero cloud count and available local slots, so reporting a refusal cannot mask an immediate provider switch. Protect the failed assignment, while independent eligible work and requested returns continue.
- `crew/rules/cloud-times.ts:17–70` bases silence on branch observations, including a 15-minute uncertain-start window and separate nudge grace periods. `crew/rules/cloud-arrivals.ts:13–32` pauses starts after a dead machine. Scope failure signals to the responsible cloud. Keep shared local occupancy inspection (`crew/deps.ts:52`) distinct from invoking a paid CLI.
- `hub/schema.ts:3–11,140–165,199–217`, `hub/open.ts:74–83,96–109`, `hub/change.ts:206–212` and `hub/replace.ts:17–49` show why adding columns alone cannot prevent misrouting. Writer 3 (including 2.106.0 at df5fc643) knows only Claude Cloud. Use the existing minimum-writer mechanism by the first persist of incompatible intent, including a run without a worker. Recover that minimum from surviving rows after damage. Keep reads and compatible local work independent of cloud setup. Test stale writers already connected.
- `claims/claim-row.ts:5–24`, `claims/document.ts:46–58`, `crew/claimant.ts:14–21` and `commands/crew/give-up-worker.ts:33–78` show why a remote-only claim must stay protected without fabricating a provider or stop receipt. Preserve one synthetic claim ID through native identity changes ([earlier decision](../../cloud-workers/ledger/decision-one-id-for-worker-and-claim.md)). Test recovery and explicit release with and without the local row.

## Reuse

Keep the current board and claim protocol, local merge checks and branch reports. Add provider-aware CLI handling for partial output, long turns and follow-ups. Use branch acknowledgments as the durable proof of delivery. Extend existing writer checks, placement and recovery, including same-count changes during preparation. Scope old Claude assumptions to legacy requests and Claude workers.

## Still open

One focused real trial belongs first in implementation. The [environment documentation](https://learn.chatgpt.com/docs/environments/cloud-environments#limit-github-repository-access) makes repository access dependent on permissions and network settings. The CRM trial (`docs/specs/team-cloud-setup/research/phase-7b/2026-12-25-small-test-after-the-publish.md:3–5,18–46` in CRM) used a browser, started above the repo, needed extra setup permission and passed tests. It did not verify CLI operation or branch delivery.

Use a disposable assignment in a prepared environment. Prove the checkout, initial branch push, thread receipt, a parked question, same-thread answer and acknowledgment, and the final carried commit. Observe CLI disconnect/recovery and test a targeted stop on that trial without risking real work. Keep credentials and live user phases out of it. Establish which evidence survives early client exit before choosing how long to keep it attached. A failed push, unavailable environment or approval wait must surface the actual cause. Do not advertise working Codex crews on CLI help or a thread ID alone.
