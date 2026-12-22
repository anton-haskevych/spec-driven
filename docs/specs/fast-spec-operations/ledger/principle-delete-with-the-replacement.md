---
kind: principle
applies-to: [general, load-bearing]
created: 2026-12-22T15:44:29-08:00
---

# A phase is done when the old path is gone

Each phase lists what it replaces. Delete it in the same PR, with its tests, its file formats and its recovery code. Leave no switch back and no second reader "for now".

Anton asked for this on December 22: no duplication, no second source of truth, no code smells. Before this spec the tools had about 11 answers to "is it running?" and four half-built worker interfaces, each added beside the last.
