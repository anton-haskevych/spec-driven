# Why these three improvements

Six reviewers ranked 14 choices for benefit and ease. The perspectives were plugin maintenance, performance, reliability, monorepo engineering, test engineering and daily operation. All six recommended pairing one reading checklist with explicit coverage. They ranked the first-test proposal among the easiest changes.

| Selected change | Mean benefit rank | Mean ease rank |
|---|---:|---:|
| Shared checklist and batched reads | 1.00 | 2.50 |
| Explicit coverage and outstanding reads | 2.50 | 6.67 |
| First test proposed during recon | 3.00 | 2.50 |

Lower ranks are better. The unchanged control was included. These are judgments about priorities. The implementation starts with coverage because correct batching depends on knowing what is still missing.

The first phase 4 commit in the Codex port took about 345 seconds from session start. The first test command began around second 266. Thirteen parent shell calls preceded or included successful bootstrap around second 79, including retries during a temporary occupancy conflict. Those timings mix reading, waiting, writing and review. They cannot establish how much time batching will save.

All reviewers favored live inputs and measurement through a relevant failing assertion. They opposed a hook blocking rereads. Retain preflight, council, TDD and the existing verification gates. Defer indexing, persistent caching, automatic test selection across languages and changes to review staffing.
