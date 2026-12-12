import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { managedHandoff } from "../commands/managed-handoff";
import type { AsyncRunner, Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { enterManaged } from "../runtime/codex/managed-entry";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { fixture, ports } from "./managed-entry";
import { claimant } from "./runtime-claim-factories";
import { cannedGh, routeGh, stubRunner } from "./stub-runner";

export async function interruptedRace(repo: TestRepo, runner: Runner, asyncRunner: AsyncRunner,
  race: "feature" | "main" | "claim" | "record" | "refusal") {
  const op = fixture(repo, "main");
  const { target: { spec, phase, branch, docs, defaultBranch }, generation } = op;
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const gh = routeGh(stubRunner([[["gh", "pr", "view", branch], { code: 1, stderr: "no pull requests found" }]]), runner);
  const deps = ports(repo, claimant, generation, { runner: gh, asyncRunner: cannedGh(asyncRunner, [[["gh"], { stdout: "[]" }]]) });
  const entered = await enterManaged(deps.cwd, { ...op, action: "execute" }, deps);
  if (!entered.ok) throw Error(entered.reason);
  if (entered.value.kind !== "ready") throw Error("expected held phase");
  const { expected } = entered.value;
  const claim = claimRef(spec, phase);
  const feature = "refs/heads/" + branch;
  const approvedHeads = { main: remote("rev-parse", "main"), branch: op.target.head, board: remote("rev-parse", RECORD_REF) };
  const mirror = join(deps.cwd, claimPath);
  const before = readFileSync(mirror, "utf8");
  const note = "Keep this note and the reservation.\n";
  repo.write("docs/specs/alpha/in-flight/phase-1.md", note);
  repo.commitAll("pending handoff");
  const head = repo.git("rev-parse", "HEAD");
  const request = { spec, phase, expected, head, defaultBranch, docs, plan: { kind: "files" }, note, approvedHeads } as const;
  let pushes = 0;
  let released = false;
  let arrived = "";
  const result = await managedHandoff(deps.cwd, request, {
    ...deps.claims, generation,
    async endSession() {
      released = true;
      return { ok: false, reason: "unexpected end" };
    },
    runner: { run(argv, options) {
      if (argv[1] !== "push") return gh.run(argv, options);
      pushes++;
      if (!argv.includes("--atomic")) throw Error("unexpected release");
      const sent = gh.run(argv, options);
      if (sent.code !== 0) throw Error(sent.stderr);
      if (race !== "refusal") {
        const ref = { feature, claim, main: "refs/heads/main", record: RECORD_REF }[race];
        const prior = remote("rev-parse", ref);
        const message = race === "claim" ? remote("log", "-1", "--format=%B", ref) : "same tree, different history";
        const moved = remote("commit-tree", prior + "^{tree}", "-p", prior, "-m", message);
        remote("update-ref", ref, moved, prior);
      }
      arrived = remote("show-ref");
      const stdout = race === "refusal" ? "!\t" + head + ":" + feature + "\t[rejected]\n" : "";
      return { code: 1, stdout, stderr: "interrupted" };
    } },
  });
  expect(arrived).not.toBe("");
  expect(result.ok).toBeFalse();
  expect(pushes).toBe(1);
  expect(released).toBeFalse();
  expect(remote("show-ref")).toBe(arrived);
  expect(readFileSync(mirror, "utf8")).toBe(before);
  expect(remote("show", RECORD_REF + ":" + sessionDocPath(claimant))).toContain(claimant.id);
}
