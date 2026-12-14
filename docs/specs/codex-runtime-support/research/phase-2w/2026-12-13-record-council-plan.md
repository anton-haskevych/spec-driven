# Phase 2w · Code council on scoped writes

2026-12-13. One selection must reach a single attributed effect, including interrupted record sends. Three independent read-only Codex reviews completed before implementation.

| Seat | Verdict and adopted amendment |
|---|---|
| architecture · integration architect | Adopt with amendments. Separate dispatch from phase and lane guards. Preserve typed failure outcomes. Verify publication inside the scoped push wrapper while the underlying port can still see the new tip. |
| recovery · principal engineer | Adopt with amendments. Check the exact selected queue snapshot under the lock before replay. Spend explicit PR no-ops once. Preserve prepareBoardChange.original and all actor checks. |
| testing · adversarial tester | Accept with amendments. Repeat the same command, verify exact child and passive observation independently. Vary source metadata under the same quote. Test unavailable readback separately from lost send response. |

All three endorsed the first registered PR regression. record/replay.ts:31–40 and record/outbox.ts:159–163 retire attempts before later checks. Preserve uncertain attempted sends via the existing offline result. No global legacy retry change. No forks.
