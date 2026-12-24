# Code Map: Cloud Workers

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/runtime/worker-host.ts` | the interface the cloud host fills | |
| `skills/spec/tools/runtime/liveness.ts` | silence must be unknown, never ended | |
| `skills/spec/tools/crew/rules/crews.ts` | the worker row gains its place | |
| `skills/spec/tools/crew/rules/slots.ts` | cloud workers take no slot | |
| `skills/spec/tools/crew/worker-ports.ts` | picks the host; treats "not Claude" as Codex today | |
| `skills/spec/tools/crew/brief.ts` | the brief a cloud worker can't use | |
| `skills/spec/tools/plan/record-tick.ts` | ticks HEAD of a folder today | |
| `skills/spec/tools/commands/crew/launch-request.ts` | where `--cloud` is read | |
| `skills/spec/oversee-crew.md`, `skills/spec/execute.md` | instructions for both sides | |

## External references

- CRM repo spec `team-cloud-setup`
