---
kind: gotcha
applies-to: [phase 2a, phase 2d, phase 4d]
created: 2026-12-11T13:37:21-08:00
---

# Verify raw Git worktree membership for the pilot

The normal workspace list intentionally hides resolve-docs temporary trees and skips bare roots. Its count can be one while a sibling shares the common directory or the only visible checkout is itself linked. Check unfiltered Git porcelain with NUL separators at the isolation boundary. Repeat the check after asynchronous discovery. Keep the display filter for its existing consumers.

The regression tests in skills/spec/tools/tests/pilot-workspace.git.test.ts cover both hidden cases. codex-entry.git.test.ts creates a sibling during the second native observation and verifies that a tick leaves the file unchanged.
