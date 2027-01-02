# Phase 1 preflight: the settle gets its ports from outside

Paths are relative to `skills/spec/tools/`. Builds on the [recon](2027-01-01-settle-seam-recon.md).

## Findings that change the plan

1. **The fixture can't come fully before the move.** The phase wants the merge proven with the code of today first. `recordSeenPrs` makes its record port from the runner (`plan/record-seen-prs.ts:26-27`), so no fake record gets in. The smallest seam comes first: it takes the port. The fixture proves the merge through that, and then the rest moves.
2. **A call of the runner isn't always a process.** `rev-parse --git-common-dir` is answered from files (`core/git-process.ts:61`, `core/run.ts:52`). A fixture that counts calls would hold a number that is too high. It leaves that one out.
3. **Counts of a first settle mean nothing.** A fake record writes without Git, while a real write costs fetches, objects and a push. Only the settle that writes nothing has an honest number.
4. **Three things in `settlePublished` are ports but built inside** (`sync/live-policy.ts:42-47`): `runsFromSource()`, `releaseGitHub(...)`, `allowedStatuses(cwd)`. With the first inside, no test in a checkout reaches the release half.
5. **A second settle at the same `at` is cut short** (`sync/release-observe.ts:57`). The fixture moves its clock with each settle, as a read of the PRs does.
6. **One process goes away.** Once `recordSeenPrs` takes the port, its own `remote get-url origin` is gone. Nothing else depends on it: `gitPorts` refuses a clone without origin already (`sync/keep-current.ts:113`).

## Clean Architecture and SOLID against the settle

- **DIP, fix here.** The order of the steps names Git, `gh`, the package's folder and a file of the project. They go into one object built by `settle-ports.ts`.
- **SRP, bites.** `live-policy.ts` holds reads of Git (`changedPaths`, `stillPublished`) and the wiring of the release half. The wiring stays a step of the settle and takes the ports. What is derived from Git for this main (`paths`, `contains`, evidence) depends on the main of this settle, so it can't be a fixed port and stays with the step.
- **ISP, bites.** `recordSeenPrs` needs Git and the record, not all ports. It takes those two.
- **ADP, bites.** `settle.ts` loads `live-policy.ts`, so the type of the ports can't come from `settle.ts` into it. `live-policy.ts` names what the release half needs, and the settle's ports are that type.
- **House idiom.** Ports are an interface beside their user (`RoundPorts` in `sync/round.ts`, `SendPorts`), and the real ones stand in `*-ports.ts` (`sync/sender-ports.ts`, `sync/write-ports.ts`). The plan follows it.
- DDD: inert. No rule or name of the domain changes.

## Guards

`runtime-boundaries.test.ts` covers `sync/` with all files in it, also new ones. `import/no-cycle` and `module-boundaries.test.ts` see a loop between the two new files. No guard would notice somebody building real ports in another file. That is not worth a guard now.

## Testing, beyond the recon

- The count is held per question and not only as a sum, so a failure says which one grew.
- Two sizes, exact numbers for both. Phases 3 to 5 lower them.
- `fake-history.ts` gets its three answers a case of its own in the same simulator file only if the settle test can't show them. An unproven task on a sibling commit shows "sibling", one whose commit is nowhere shows "missing".

## Amendments: the plan

1. `fake-history.ts`: `--is-ancestor` answers 0, 1 and 128. Names of refs are looked up in a `refs` map. Plain `merge-base` stays for its users.
2. `recordSeenPrs(git, port, confirmed, rows, defaultBranch)`.
3. `tests/many-merges.ts`: a hub, a fake record that is brought into the hub after each settle, a history with main, and for a size `n` specs of each kind: merged and not proven yet, never provable (sibling, missing), released by itself, waiting for a manual release, done long ago. `settle()` moves the clock, runs the real settle and returns what was asked.
4. `tests/simulator/one-settle.test.ts`: first the proof and its refusal, then the release, then the count of a settle with nothing to do at two sizes, after the board stopped moving.
5. `sync/settle.ts`: `settle(ports, at)` reads main, PRs and board from the hub, runs the PR half, then the release half. `sync/settle-ports.ts`: `settlePorts(hub, project, clone, record, now)`.
6. `live-policy.ts`: `settlePublished(ports, main, at)`, with `git`, `record`, `github(branch)`, `source` and `allowed()` from the ports.
7. The fixture uses `settlePorts` with its runner and its record and changes only `source`, so the wiring is under test too.
8. `keep-current.ts`: its `settle` only builds the ports and calls the settle.

## Defaults applied

- One process fewer per settle (finding 6) counts as "did what it did before".
- Two evidence objects per settle stay, because sharing one is phase 3's work on answers.
- Calls to the remote are counted apart from local Git.

## Forks for you

None.
