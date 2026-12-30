---
kind: decision
applies-to: [phase 7]
created: 2026-12-30T04:43:23-08:00
---

# A cloud worker whose launch was closed isn't stopped, so nothing it does outside Git is fenced by Git

A silent, stopped or brought back worker keeps its machine. Its branch is swept when everything landed, and a plain push makes it again, so "my note was pushed" doesn't prove that the phase is still its own. Before each outside change its text makes it look whether `git ls-remote` still shows its last commit. A small window stays, and so does a branch kept because its last commits didn't fit.

Whoever goes on learns of a change in three ways: every text that is no evidence goes into the hand-off note (`noted` in `crew/rules/cloud-report.ts`), the commits are on the phase's branch, and the text says that somebody was there before (`wasBegunBefore`, also after a stop).

Setup never goes on in the cloud by itself. What could, is a finished setup with a new task, and nobody named that one.
