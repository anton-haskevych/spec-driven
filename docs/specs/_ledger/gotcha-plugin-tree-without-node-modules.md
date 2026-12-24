---
kind: gotcha
paths: [skills/spec/tools/**/*.ts, package.json, tsconfig.json]
created: 2026-11-17T18:27:28-08:00
seen-in: [oversee-one-spec]
---

# A plugin worktree without node_modules fails typecheck and test:fast: run bun install first

Run `bun install` once in a fresh worktree. Without `node_modules`, `bun check` stops on
"Cannot find type definition file for 'bun'" and `bun run test:fast` fails on
"Cannot find module '@ast-grep/napi'" from `tests/real-git/repo-builds.ts`.

Seen 2026-11-17 in `oversee-one-spec-pr-d`, a tree reused across phases: 2 "failures" that were only the missing install.
