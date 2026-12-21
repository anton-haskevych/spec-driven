---
date: 2026-12-20
wave: 3
lens: implementation
slug: isolated-experiments
brief: product-brief.md
---

# Three isolated experiments

*Immutable research for the [approved brief](../product-brief.md). Paths start at `skills/spec/tools/` unless otherwise stated.*

## Setup and limits

These December 20 trials used an archive of 05925f76, plugin 2.97.21, Bun 1.5.0, macOS and Codex 0.179.0. They predate the merged Fast Reliable Commands changes. Each scenario used a disposable home, local socket and isolated state. No live workers, published changes, user credentials or cloud model requests were used. The original local experiment bundle is named `overseers-never-stall-experiments-2026-12-20`. Its case names below identify the corresponding traces. These notes are sufficient to rebuild the scenarios without that bundle.

## 1. Scheduling and controller lifetime

Use a bare file origin, two dependent tasks in one lane, one worker slot and a real isolated Codex app server. Serve scripted Responses events on loopback. Stub GitHub and point discovery only at the disposable server. Send a single controller instruction to drive the packaged crew commands. Each worker gets a scripted shell command, takes its own claim, checks its parent's value, commits a new value, records a tick and handoff, merges back, releases its claim and ends its session. Read back both remote notes and commits, unchanged main, empty remote claims and a final PR hold. Repeat the tick and count actual launches.

| Case | Observation |
|---|---|
| Ordinary | Both workers started in sequence before the second controller provider request. Nine ticks, five without a close, launch or reported issue. Accelerated local and remote checks at 2 s and 4 s. |
| Pause | The first worker closed. An extra tick launched nothing. A stale controller was rejected. Explicit resume launched the second once. |
| Idle | The controller ended after launching the first worker. The next tick refused the idle caller. |
| Yield | The tool returned a running shell after about 30 s. The scripted reply ended the turn. At 47.35 s the shell saw the completion event. The next tick refused the inactive controller. |
| Event and event-drop | Four ticks each, including the deliberate repeat. One missing event recovered from a 9 s fallback read. Both handoffs landed once. |

The successful controller received one scheduling instruction and a closing provider response that waited for the driver when necessary. This proves that routine selection can run in a loop. It does **not** prove independence from a live model turn. The ordinary and event runs took 31.36 and 32.03 seconds respectively. Only the reduction in redundant checks was observed.

## 2. Delivery

A second connection using the plugin transport filtered status frames by thread and checked the latest turn. All 12 target completions arrived. Three unrelated turns and four duplicate checks produced no extra wake. From releasing the scripted response to the verified listener result the median was 14.54 ms and the maximum 241.28 ms. Deliberately suppress one hint and disconnect before another. Both were recovered once by an explicit fresh sample. The stream did not replay them. No second writer was attached.

## 3. Fairness

Five Bun controllers in two temporary repositories shared the actual machine lock and reservation transactions. Synthetic eligibility, an experimental FIFO file, a test driver for release and expiry, and lightweight shell children replaced real workloads. Start A and B with two jobs each, C and D with one, E with none. Without the queue, E missed three successive openings when A refilled first.

Each full prototype run gave E, B, C, D, A four successive rounds across 20 individual openings. Four paired releases each reached two different crews. Ten five-way races each honored the queued turn even with the winner requesting last. No duplicate child or more than six occupied slots. Pause, transfer, missed notification, restart and expiry passed. One unconfirmed attempt remained charged through five simulated expiry windows.

| Transport, 20 single openings per run | Median offer to wake | Worst wake | Median offer to child |
|---|---:|---:|---:|
| Directory, first / repeat | 998.5 / 10.5 ms | 3,454 / 1,443 ms | 1,056 / 104.5 ms |
| Local socket, first / repeat | <1 / <1 ms | 4 / 3 ms | 83 / 57.5 ms |

Zero readings were below millisecond resolution. Two harness setup and decoding errors were corrected before accepting results. The second run of each transport confirmed equal allocation, not a latency guarantee.

## Still open

Prove real authority after a turn ends, cross-host and older-caller behavior, atomic recovery across queue and reservation writes, lifecycle after process loss and actual shared monitoring cost. Independent launch and teardown behavior on Claude was not measured. Keep comparisons scoped to the current candidate and the original scenarios.
