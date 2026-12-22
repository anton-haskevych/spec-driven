# 2.96.0 crew readers

Five modules from spec-driven 2.96.0 at `dc82465f`, taken with `git show`: the reservation document, worker ownership, the run file, the crew folder reader and the workspace lock. Only relative imports of shared modules were relocated. `manifest.json` holds the original SHA-256 values and the reversible substitutions, and `legacy-crew-readers.test.ts` checks them.

Shared helpers are live imports. If one changes how these readers behave, freeze it here. Never edit a reader to make a test pass. Production imports nothing from this folder.
