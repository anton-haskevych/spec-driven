---
kind: gotcha
applies-to: [general]
created: 2026-12-22T17:35:47-08:00
---

# Knip can't see a parameter nobody passes, and it can keep whole files alive

Knip judges files, exports and types. An optional parameter, a union member or a returned method that no caller uses looks live, and so does all it imports. In phase 1 four unused parameters of `readRestartHost` kept seven files alive, and `previousTurn` handled five actions although its one caller sends one.

When a phase replaces a path, read the callers of each function on it and drop the parameters and branches none of them uses. If the function checks a saved digest, compare old and new output before deleting the old code.
