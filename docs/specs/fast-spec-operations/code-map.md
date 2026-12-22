# Code Map — Fast, Reliable Spec Operations

Load-bearing files this spec depends on or introduces. Paths start at `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `runtime/liveness.ts` | The one rule for "is it running?" | |
| `runtime/crew-host.ts` | Half-built worker interface the adapter replaces | |
| `crew/reservation-transaction.ts` | Lease, lock and compare around every worker change | |
| `crew/slot-queue.ts` | Pure rule for who gets the next place | |
| `crew/wait-loop.ts` | Every wait goes through it | |
| `crew/coordinator.ts` | The process that keeps crews moving | |
| `record/ref.ts` | The board record on the remote | |
| `record/outbox.ts` | Unsent board changes today | |
| `claims/store.ts` | Local claims today | |
| `board/load.ts` | The slow step many commands share | |
| `close/verdict.ts` | Decides whether it is safe to close | |

## External references

- [SQLite WAL](https://www.sqlite.org/wal.html), [bun:sqlite](https://bun.com/docs/runtime/sqlite)
- [fast-check](https://fast-check.dev), [Knip](https://knip.dev)
