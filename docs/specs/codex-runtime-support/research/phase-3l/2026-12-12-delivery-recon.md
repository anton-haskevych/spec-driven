# 3l · Interactive delivery repair recon

Two independent read-only Codex readers traced the recorded terminal and native receiver paths. The original negative tests were registered under crew-launch.git.test.ts. Both the initial 3l tree and its unmodified base failed at interactive-request-cases.ts:213 and :266. The estimate is two contract repairs plus a fresh-process run of both recordings. Use bun test ./skills/spec/tools/tests/crew-launch.git.test.ts -t 'private held PR launch'. Preserve the negative steps before each positive assertion.

## Seam and reuse

Paths start at skills/spec/tools. D means runtime/codex.

- b962ff7c introduced D/host-restart.ts:33 before capture. D/writer-project.ts:123 and D/writer-project-local.ts:36–40 refuse an unobserved reservation. launch/interactive-hold.ts:48–58 and D/interactive-receiver.ts:82–96 require it to be unobserved while verifying the first receiver. The initial check now prevents the restricted reconciliation read at launch/interactive-request-host.ts:40–49.
- b73ae7a2 moved preparation into launch/pr-inspection.ts:138–155. That path appended hold after installation. launch/interactive.ts:78,102 puts hold after phase in the reserved target. The two pass structural comparison but differ when launch/interactive-request-approval.ts:39–41 hashes the exact question. launch/interactive-request-claude.ts:39–59 reads the serialized reservation before calling the recording terminal.
- Reuse the planner, original Codex ticket and receiver witness, or the invitation, transcript and process witness. Writer participation must retain the receiver as a required live writer. Test the narrow inventory admission and refusals alongside both recorded deliveries. The recording fixture is already over 500 lines. Keep it unchanged and put new focused cases in a separate test.
