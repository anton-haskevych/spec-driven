---
date: 2026-12-31
wave: 4
lens: implementation
slug: a-second-look-without-the-first
brief: product-brief.md
---

# Recon — a second look without the first

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

A fresh agent got only the symptom and the code of 2026-12-31 before PR #224. It knew nothing of this spec. It reached the same cause on its own: the answer has no owner and isn't remembered. Everything here is its report. The lead has not run it again.

## Reported, new to this spec
- **One read, many starts.** With 8 readers waiting for one read of the PRs, one read led to 8 settle processes. Each reader that sees the newer time starts one (`sync/keep-current.ts`, `refresh`). The plan of local-first-commands phase 4 said that the one whose round brought the data starts it.
- **How it got in.** Settling used to run inside the command, which held it back. On 2026-12-29 it moved to the background so that commands stop waiting. Look, bring and send had turns of their own there. Settling got none until PR #224.
- **The biggest cost before the catch-up was the older merges.** `recordOlderMerges` read the board one document per Git process: about 450 processes and 7 s, and the result was "unchanged". The same 24 or 25 merges came back on four boards from 2026-12-26 on. Many of their tasks lack what the proof needs. After the large write of 21:08 there were 11.
- **Failed releases are asked about without end.** Four from 2026-12-26 were still asked about on 2026-12-31.
- One settle before the fix: about 550 to 640 Git processes and 9 s on a quiet Mac, without GitHub's time.

## What it adds
- An answer needs a third value that is kept: "this can't be proven". Without it the same work comes back for good.
- The missing test: several readers, one read, one start, and no Git when nothing changed. Today's test has one reader.

## Limits
It replayed older boards with that evening's PR list and release checks. It did not reproduce "many minutes at load 180" and doesn't know what raised the load first.
