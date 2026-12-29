---
kind: gotcha
applies-to: [phase 6, 11]
created: 2026-12-29T03:44:00+00:00
---

# Classify a directed plan read before opening crews

Current overseers put the command immediately after the spec. Older sessions can insert a token there.
A fixed offset can route a read through migration and wake the sender before the handler runs.
Use the same parser for guarding and dispatch, and keep apply behind writer protection.
