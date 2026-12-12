# Phase 3 walkthrough · 2026-12-11

## Scope

The installed alias accepted `faster-execute-context phase 3` as `execute faster-execute-context 3` at clean 06e777d091de6e3874921845ce3dda8456b57c38. Local pilot, no managed claim. The branch change is 31adddad48ff3035a90e3c3069976308b14b2219. The installed package is different.

The installed 2.80.0 candidate matched the phase 2 revision. The native entry verified the initiating thread in an isolated checkout with CLI 0.177.1 and app-server 0.177.3. Machine paths and session identifiers are omitted from this public copy.

## What changed after review

Two explorers reported before [recon](2026-12-11-first-test-recon.md). [Preflight](2026-12-11-first-test-preflight.md) narrowed the wiring check to the shared estimate. Three independent [reviewers](2026-12-11-first-test-council-plan.md) caught a false positive. A summary could contain `2 omitted` even when both decisions lost their priority. The TDD reviewer supplied the replacement assertion in the working decomposition. The original note stayed unchanged.

I ran Bun 1.4.4 outside the repo in an empty temporary directory. The test supplied two `{priority: "phase"}` rows to a small summary function. Its initial implementation counted rows correctly but labeled them all general. This was a deliberately faulty fixture. The actual phase 1 renderer already handles priority.

| Run in order | Observed result | Counts as Red? |
|---|---|---|
| Missing module before setup | Exit 1, cannot find module `./summary`, one error, no assertion | No |
| Module present, filter `-t 'no such decision'` | Exit 1, matched 0 tests, skipped 1 | No |
| `bun test summary.test.ts -t 'omitted decisions'` | Exit 1, one failing test, one assertion at summary.test.ts:5 | Yes |
| Same command after grouping rows by priority | Exit 0, one pass, one assertion | Green |

```text
omitted decisions retain their priority
expect(summary(rows)).toBe("2 omitted (2 phase) — ledger/INDEX.md")
Expected: "2 omitted (2 phase) — ledger/INDEX.md"
Received: "2 omitted (2 general) — ledger/INDEX.md"
```

The actual branch test was also test-first. An initial section lookup selected the wrong headings. I excluded that run, fixed the lookup and repeated `bun test skill-wiring.test.ts -t 'first behavioral test'`. Two tests then failed on missing proposal detail and independent challenge in the original guide. After editing the guide both passed with 12 expectations. No prerequisite extraction was necessary.

## Paths and limits

- In the checkout both external and inline paths end before the same synthesis. I compared 31addda to 06e777d. Entry through §1, both explorer instructions, the preflight inputs through the approval stop, and Implement through the end of the file were byte-identical. The tests check the shared estimate, independent challenge, amendment, Red before Implement and task exit. Existing tests check council order, approval evidence, confirmation and claim retry.
- For a separate task-only example I passed a disposable `createContextFixture` project to the branch's `contextPack`. Its only phase was `code: false`. After retaining the fixture's ledger index to clear two synthetic warnings, doctor was clean. The pack directed me to Task phases. I read the brief and wrote “Review your order before confirming payment.” The real evidence helper accepted `copy/notice.md` and the formatter produced `- [x] Draft a one-sentence checkout notice — copy/notice.md`. No recon, proposal, council or test run for that task. No real plan tick or publication.
- The first corrected wiring failure was about 147 seconds after the installed request, and the disposable assertion about 152 seconds after it, from shell timestamps. This excludes the separate launch wait and includes review and fixture work. These are different checks in one session, with no matched baseline. No speedup inferred.
- This session used the installed bundled explorer. Both branch routes were checked as instructions. Fresh installed Claude and Codex runs of the branch, an actual external versus inline comparison, confirmed resume on a fresh host, managed operations and matched timing remain unverified.
