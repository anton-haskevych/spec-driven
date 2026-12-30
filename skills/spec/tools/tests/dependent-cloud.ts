import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { serializeDoc } from "../record/document";
import { waitingHere } from "../record/changes-here";
import { gitRecordPort } from "../record/ref";
import { phaseDocPath } from "../plan/kinds";
import { cloudLane, existingLane, lane } from "./cloud-lane";
import { isolatedRunner } from "./git-repo";
import { valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { joinedFiles } from "./tree";
import { saveUnsent } from "./unsent-fixture";

function dependency(it: ReturnType<typeof cloudLane>) {
  const { repo } = it;
  const folder = existingLane(it);
  const local = folder.git("rev-parse", "HEAD"), remote = it.remote(lane);
  const producer = phaseDoc({ tasks: [task({ done: true })] });
  joinedFiles(repo, [producer], "beta");
  repo.commitAll("publish beta");
  repo.git("push", "-q", "origin", "main");
  const main = it.remote("main");
  producer.merges = [{ number: 1, head: main, mergedSha: main, tasks: ["1.1"] }];
  const consumer = phaseDoc({ id: "2", pr: "C", needsMerged: ["beta#1"] });
  const port = gitRecordPort(gitAt(repo.dir, isolatedRunner))!;
  const publish = (docs: Record<string, unknown>) => {
    const tip = port.fetchTip();
    if (tip.kind !== "at") throw Error(tip.kind);
    const changes = Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) }));
    const landed = valueOf(port.commit(tip, changes, "update dependencies"));
    expect(port.push(landed, tip).kind).toBe("pushed");
  };
  publish({ ...joinedDocs("alpha", [consumer], { layout: 5, status: "active", specBranch: { cutFrom: local, shipAlone: ["C"] } }),
    ...joinedDocs("beta", [producer], { layout: 5, status: "active" }) });
  return { local, remote, main, reopen: () => publish({ [phaseDocPath("beta", "1")]: phaseDoc() }),
    addSibling: () => publish({ [phaseDocPath("alpha", "3")]: phaseDoc({ id: "3", pr: "C", sameFilesAs: ["2"] }) }) };
}

test("dependent cloud work reuses an independent lane with its local, published and required code", async () => {
  using it = cloudLane();
  const { local, remote, main } = dependency(it);
  const result = await it.launch();
  expect(it.sent, result).toHaveLength(1);
  const base = it.sent[0]!.cloud;
  for (const tip of [local, remote, main]) expect(it.repo.git("merge-base", tip, base)).toBe(tip);
  expect(it.repo.git("show", base + ":prerequisite")).toBe("ready");
}, 30_000);

// `then` runs once, right after the start has pushed that.
function after(it: ReturnType<typeof cloudLane>, point: "claim" | "cut", then: () => void) {
  const { runner } = it.deps;
  const destination = point === "claim" ? ":refs/spec-claims/alpha/2" : ":refs/heads/cloud/";
  let done = false;
  it.deps.runner = { run(args, options) {
    const result = runner.run(args, options);
    if (!done && args.includes("push") && args.some(arg => arg.includes(destination)) && !result.code) {
      done = true;
      then();
    }
    return result;
  } };
  return () => done;
}

test.each(["claim", "cut"] as const)("dependent cloud work stops when its producer reopens at %s", async point => {
  using it = cloudLane();
  const { reopen, remote } = dependency(it);
  const reopened = after(it, point, reopen);
  const result = await it.launch();
  expect(reopened(), result).toBeTrue();
  expect(it.sent.length, result).toBe(0);
  expect(it.claims()).toBeEmpty();
  expect(it.rows()).toMatchObject([{ state: "withdrawn" }]);
  if (point === "claim") expect(it.remote(lane)).toBe(remote);
}, 30_000);

test("what is saved or lands elsewhere in the plan between the claim and the cut stops no start", async () => {
  using it = cloudLane();
  const { addSibling } = dependency(it), git = gitAt(it.repo.dir, isolatedRunner);
  let saved = 0;
  const ran = after(it, "claim", () => {
    addSibling();
    saved = saveUnsent(git, { command: "park", args: { spec: "alpha", phase: "3", question: "Which one?", at: new Date().toISOString() } });
  });
  const result = await it.launch();
  expect(ran(), result).toBeTrue();
  expect(it.sent, result).toHaveLength(1);
  expect(valueOf(waitingHere(git)).map(({ id }) => id)).toEqual([saved]);
}, 30_000);
