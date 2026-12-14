import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { decodeRemoteClaimDocument } from "../claims/remote-documents";
import { managedBoard } from "../commands/managed-board";
import type { AsyncRunner, Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { managedEnd } from "../runtime/codex/managed-end";
import { enterManaged } from "../runtime/codex/managed-entry";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { ports } from "./managed-entry";
import { claimant } from "./runtime-claim-factories";
import { joinedFixture } from "./shared-handoff";
import { cannedGh, routeGh, stubRunner } from "./stub-runner";

export async function acceptedJoinedFeature(repo: TestRepo, runner: Runner, asyncRunner: AsyncRunner,
  race: "none" | "feature" | "main" | "claim" | "late-holder" | "record" | "lease" | "refusal" | "not-sent") {
  const start = joinedFixture(repo, runner);
  const { target: { spec, phase, branch, docs, defaultBranch }, generation } = start;
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const gh = routeGh(stubRunner([[["gh", "pr", "view", branch], { code: 1, stderr: "no pull requests found" }]]), runner);
  const deps = ports(repo, claimant, generation, { runner: gh, asyncRunner: cannedGh(asyncRunner, [[["gh"], { stdout: "[]" }]]) });
  const entered = await enterManaged(deps.cwd, { ...start, action: "execute" }, deps);
  if (!entered.ok || entered.value.kind !== "ready") throw Error("missing published pickup");
  const { expected } = entered.value;
  const claim = claimRef(spec, phase);
  const path = phaseDocPath(spec, phase);
  const phaseVersion = remote("rev-parse", RECORD_REF + ":" + path);
  const note = "Continue the joined phase.\n";
  const written = await managedBoard(deps.cwd, { action: "note", spec, phase, expected, phaseVersion, note, generation },
    { ...deps.board, holder: deps.claims.holder, read: deps.claims.read });
  if (!written.ok || written.value.kind !== "landed") throw Error("missing approved board note");
  const board = written.value.sha;
  const feature = "refs/heads/" + branch;
  const main = remote("rev-parse", "main");
  const lease = remote("rev-parse", claim);
  const session = sessionDocPath(claimant);
  const marker = join(deps.cwd, claimPath);
  const before = readFileSync(marker, "utf8");
  const saved = remote("show", board + ":" + path);
  expect(JSON.parse(saved).handoff).toMatchObject({ note, actor: { ref: claimant } });
  repo.write("src/alpha.ts", "published feature\n");
  repo.commitAll("continue joined work");
  const head = repo.git("rev-parse", "HEAD");
  const request = { spec, phase, expected, head, defaultBranch, docs, plan: { kind: "joined", recordHead: board }, note,
    approvedHeads: { main, branch: start.target.head, board } } as const;
  const pushes: string[] = [];
  let arrived = "";
  let displaced = "";
  function replaceHolder() {
    const source = JSON.parse(remote("log", "-1", "--format=%B", lease));
    const message = JSON.stringify({ ...source, holder: { host: "other-machine", user: "other-owner" } });
    const next = remote("commit-tree", lease + "^{tree}", "-p", lease, "-m", message);
    if (!decodeRemoteClaimDocument(message, next).ok) throw Error("invalid replacement claim");
    remote("update-ref", claim, next, lease);
    displaced = remote("show-ref");
  }
  const result = await managedEnd(deps.cwd, { action: "handoff", generation, request }, {
    ...deps.claims,
    runner: { run(argv, options) {
      if (argv[1] !== "push") {
        const observed = gh.run(argv, options);
        if (race === "late-holder" && arrived && !displaced && argv[1] === "ls-remote" && argv.includes("--symref")
          && argv.includes(feature) && argv.includes(claim)) replaceHolder();
        return observed;
      }
      pushes.push(argv.join(" "));
      if (!argv.includes("--atomic")) {
        if (race !== "none") throw Error("unexpected release");
        return gh.run(argv, options);
      }
      if (race !== "not-sent") {
        const sent = gh.run(argv, options);
        if (sent.code) throw Error(sent.stderr);
      }
      if (race === "lease") writeFileSync(join(deps.cwd, ".git/spec-board/workspace.lock"), "other operation");
      if (race === "claim") replaceHolder();
      if (race === "feature" || race === "main" || race === "record") {
        const ref = { feature, main: "refs/heads/main", record: RECORD_REF }[race];
        const prior = remote("rev-parse", ref);
        remote("update-ref", ref, remote("commit-tree", prior + "^{tree}", "-p", prior, "-m", "same tree, different history"), prior);
      }
      arrived = remote("show-ref");
      const stdout = race === "refusal" ? "!\t" + head + ":" + feature + "\t[rejected]\n" : "";
      return { code: 1, stdout, stderr: "lost feature response" };
    } },
  });
  expect(arrived).toContain((race === "record" ? remote("rev-parse", RECORD_REF) : board) + " " + RECORD_REF);
  expect(arrived).toContain((race === "claim" ? remote("rev-parse", claim) : lease) + " " + claim);
  const published = race === "not-sent" ? start.target.head : race === "feature" ? remote("rev-parse", feature) : head;
  expect(arrived).toContain(published + " " + feature);
  expect(remote("show", RECORD_REF + ":" + path)).toBe(saved);
  if (race !== "none") {
    expect(result.ok).toBeFalse();
    expect(pushes).toHaveLength(1);
    if (race === "claim" || race === "late-holder") expect(displaced).not.toBe("");
    expect(remote("show-ref")).toBe(displaced || arrived);
    expect(remote("show", RECORD_REF + ":" + session)).toContain(claimant.id);
    expect(readFileSync(marker, "utf8")).toBe(before);
    return;
  }
  expect(result).toMatchObject({ ok: true, value: { kind: "unopened", branch } });
  expect(pushes).toHaveLength(3);
  expect(pushes[1]).toContain("--force-with-lease=" + claim + ":" + lease);
  expect(pushes[2]).toContain("--force-with-lease=" + RECORD_REF + ":" + board);
  expect(remote("rev-parse", feature)).toBe(head);
  expect(remote("rev-parse", "main")).toBe(main);
  expect(remote("diff", "--name-status", board, RECORD_REF)).toBe("D\t" + session);
  expect(existsSync(marker)).toBeFalse();
}
