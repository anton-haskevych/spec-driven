import { expect } from "bun:test";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deleteClaim, pushClaim } from "../claims/remote";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { claim } from "./factories";
import type { TestRepo } from "./git-repo";
import { SPEC } from "./join-fixtures";

interface Session {
  request(): void;
  question(args: string[], answer: string): Promise<string>;
  invoke(...args: string[]): ReturnType<typeof runCoordinationRequest>;
  publish(change: "landed"): Promise<void>;
}

export async function phaseSplitChecks(repo: TestRepo, { request, question, invoke, publish }: Session) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const doc = (path: string) => JSON.parse(remote("show", RECORD_REF + ":" + path));
  const phase = (id: string) => {
    const row = readPhaseDoc(doc(phaseDocPath(SPEC, id))).doc;
    if (!row) throw Error("missing split phase");
    return row;
  };
  const before = remote("show-ref");
  const main = remote("rev-parse", "main");
  const original = phase("2");
  const [done, alpha, beta, gamma] = original.tasks;
  if (!done?.done || !alpha || !beta || !gamma) throw Error("missing split tasks");
  const split = ["phase", "split", SPEC, "2", "Build", "Review", "--items", "b:2 c:3"];
  request();
  for (const args of [split.with(5, "Missing"), split.with(3, "1"), split.with(-1, "b:4")])
    expect((await invoke(...args)).ok).toBeFalse();
  expect(remote("show-ref")).toBe(before);
  const draft = await question(split, "Yes, update this plan");
  for (const text of ["Split phase 2", "1 → 2 → 2a → 2b", "phase-2a-build.md", "phase-2b-review.md", main,
    JSON.stringify({ id: beta.id, text: "Beta" }), JSON.stringify({ id: gamma.id, text: "Gamma" })]) expect(draft).toContain(text);
  const prose = join(repo.dir, "docs/specs", SPEC, "phases/phase-2b-review.md");
  const saved = readFileSync(prose, "utf8");
  appendFileSync(prose, "Local draft\n");
  expect((await invoke("reply", "board")).ok).toBeFalse();
  expect(readFileSync(prose, "utf8")).toBe(saved + "Local draft\n");
  expect(remote("show-ref")).toBe(before);
  writeFileSync(prose, saved);
  await publish("landed");
  expect(phase("2")).toEqual({ ...original, tasks: [done, alpha] });
  expect(phase("2a")).toMatchObject({ title: "Build", tasks: [beta], needs: ["1"] });
  expect(phase("2b")).toMatchObject({ title: "Review", tasks: [gamma], needs: ["1"] });
  expect(doc(specDocPath(SPEC))).toMatchObject({ phases: ["1", "2", "2a", "2b"], planVersion: 2 });
  const after = remote("show-ref");
  expect((await invoke("reply", "board")).ok).toBeFalse();
  expect(remote("show-ref")).toBe(after);
  expect(remote("rev-parse", "main")).toBe(main);
  expect(repo.git("status", "--porcelain")).toBe("");
}

export async function phaseStructureChecks(repo: TestRepo, runner: Runner, { request, question, invoke, publish }: Session) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const refs = () => remote("show-ref");
  const phase = (id: string) => {
    const row = readPhaseDoc(JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath(SPEC, id)))).doc;
    if (!row) throw Error("phase missing");
    return row;
  };
  const dir = join(repo.dir, "docs/specs", SPEC, "phases");
  const prose = join(dir, "phase-1a-review.md");
  const text = readFileSync(prose, "utf8");
  const main = remote("rev-parse", "main");
  const start = refs();
  const first = phase("1");
  const original = phase("2");
  const yes = "Yes, update this plan";
  const reply = () => invoke("reply", "board");
  request();
  expect((await invoke("phase", "add", SPEC, "Missing")).ok).toBeFalse();
  expect(existsSync(join(dir, "phase-3-missing.md"))).toBeFalse();
  expect((await invoke("phase", "set", SPEC, "1", "--title", "Already done")).ok).toBeFalse();
  expect((await invoke("phase", "set", SPEC, "2", "--needs", "99")).ok).toBeFalse();
  expect(refs()).toBe(start);
  const add = ["phase", "add", SPEC, "Review", "--after", "1", "--code", "false", "--needs", "1", "--task", "Review the result"];
  const create = await question(add, yes);
  expect(create).toContain('Add phase 1a "Review"');
  expect(create).toContain("1 → 1a → 2");
  expect(create).toContain("phase-1a-review.md");
  expect(create).toContain("Review the result");
  expect(create).toContain(main);
  appendFileSync(prose, "Draft\n");
  expect((await reply()).ok).toBeFalse();
  expect(readFileSync(prose, "utf8")).toBe(text + "Draft\n");
  writeFileSync(prose, text);
  expect(refs()).toBe(start);
  await publish("landed");
  expect((await reply()).ok).toBeFalse();
  const added = phase("1a");
  expect(added).toMatchObject({ file: "phases/phase-1a-review.md", title: "Review", code: false, needs: ["1"],
    tasks: [{ id: "1a.1", text: "Review the result", done: false }] });
  expect(phase("2")).toEqual(original);
  const fields = ["phase", "set", SPEC, "2", "--needs", "1,1a", "--needs-deployed", "1", "--same-files-as", "1a",
    "--title", "Delivery", "--outcome", "Readers see the result."];
  request();
  const set = await question(fields, yes);
  expect(set).toContain('Set phase 2 "P2"');
  expect(set).toContain('"id":"1a","title":"Review"');
  expect(set).toContain('"needsDeployed":["1"]');
  const git = gitAt(repo.dir, runner);
  const held = pushClaim(git, { claim: claim({ spec: SPEC, phase: "2" }), holder: { host: "peer", user: "Pat" } }, { kind: "absent" });
  if (held.kind !== "pushed") throw Error("cannot seed competing claim");
  const pending = refs();
  expect((await reply()).ok).toBeFalse();
  expect(refs()).toBe(pending);
  expect(deleteClaim(git, SPEC, "2", held.sha).kind).toBe("pushed");
  await publish("landed");
  const changed = phase("2");
  expect(changed).toEqual({ ...original, needs: ["1", "1a"], needsDeployed: ["1"], sameFilesAs: ["1a"],
    title: "Delivery", outcome: "Readers see the result." });
  request();
  const stable = refs();
  expect((await invoke("phase", "set", SPEC, "1a", "--needs", "2")).ok).toBeFalse();
  expect((await invoke("phase", "set", SPEC, "1a", "--needs-deployed", "2")).ok).toBeFalse();
  expect(refs()).toBe(stable);
  const gate = await question(["phase", "set", SPEC, "2", "--gate", "design"], yes);
  expect(gate).toContain("Approval of the gate itself is a separate decision");
  await publish("landed");
  expect(phase("2")).toEqual({ ...changed, gate: "design" });
  request();
  const protectedState = refs();
  expect((await invoke("phase", "set", SPEC, "2", "--gate", "outward")).ok).toBeFalse();
  expect(refs()).toBe(protectedState);
  expect(phase("1")).toEqual(first);
  expect(phase("1a")).toEqual(added);
  expect(JSON.parse(remote("show", RECORD_REF + ":" + specDocPath(SPEC)))).toMatchObject({ phases: ["1", "1a", "2"], planVersion: 4 });
  expect(remote("rev-parse", "main")).toBe(main);
  expect(readFileSync(prose, "utf8")).toBe(text);
  expect(repo.git("status", "--porcelain")).toBe("");
}
