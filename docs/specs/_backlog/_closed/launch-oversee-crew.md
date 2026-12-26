---
title: spec.ts launch opens an overseer (oversee-crew [<spec>]) in the main checkout
tags: [launch, crew, sub-commands]
created: 2026-11-28T19:58:31-08:00
resolution: card c35
---
Anton, 2026-11-28, after a review session had to open the overseer tab by hand with osascript because launch refused: "we will need to teach it to do so eventually because this is one of my natural workflows".

Today `launch/command-line.ts:59` refuses `oversee-crew` on purpose (pinned at `tests/launch.test.ts:168`). The fix: open it in the main checkout like any launch without a phase, refusing when a live overseer already holds that run (`crew overseer [--spec]`). *Next sessions* could then offer "oversee <spec>" as a row.
