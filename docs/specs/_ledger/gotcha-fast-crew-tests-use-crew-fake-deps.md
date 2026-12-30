---
kind: gotcha
paths: [skills/spec/tools/tests/crew-*.ts, skills/spec/tools/commands/crew/**, skills/spec/tools/crew/**]
created: 2026-11-17T17:06:46-08:00
seen-in: [oversee-one-spec]
---

# A fast crew test builds its deps with `fastCrewDeps`

Import `fastCrewDeps(root)` from `tests/crew-fake-deps.ts`: a `CrewDeps` on `gitStub` whose common dir is
`<root>/.git` (a `createTree` temp dir), answering `claude …` by argv prefix. Helpers such as `cloud-lane.ts` and
`release-crew.ts` reach `tests/git-repo.ts`, so any test importing them must be a listed `*.git.test.ts`. The real-git
allowlist test fails a plain `*.test.ts` that does, and every `bun run verify` runs it.
