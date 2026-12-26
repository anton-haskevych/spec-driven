import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { launchPorts } from "../crew/launch-ports";
import type { CrewRun, Worker } from "../crew/rules/crews";
import type { RuntimeId } from "../runtime/sessions";
import { CREW_NOW, fastCrewDeps } from "./crew-fake-deps";
import { valueOf } from "./hub-fixture";
import { crewsInMemory } from "./simulator/crews-in-memory";
import { createTree, type Tree } from "./tree";

const run: CrewRun = { id: "r1", project: "crm", commonDir: "/crm/.git", spec: "tags", overseer: "o1", runner: "anton", state: "running", workers: 3, babysitters: 1, startedAt: 0 };
const SKILL = join(import.meta.dir, "../../SKILL.md");

let folder: Tree | undefined;
afterEach(() => folder?.cleanup());

async function placed(host: RuntimeId, kind: Worker["kind"], target: string, { hold = false, cloud }: { hold?: boolean } & Pick<Worker, "cloud"> = {}) {
  folder?.cleanup();
  folder = createTree("start-requests-");
  folder.write("tree/.git", "gitdir: elsewhere\n");
  const tree = join(folder.root, "tree"), briefs = join(folder.root, "briefs");
  const deps = fastCrewDeps("/crm", { gitAnswers: [[["git", "rev-parse", "HEAD"], { stdout: "abc123\n" }], [["git", "remote", "get-url", "origin"], { code: 2, stderr: "No such remote" }]] });
  const worker: Worker = { id: "w1", project: "crm", run: "r1", host, kind, spec: "tags", target, title: `tags ${kind} ${target}`, madeAt: CREW_NOW.getTime(), state: "starting", ...(cloud && { cloud }) };
  const store = crewsInMemory({ runs: [run], workers: [worker] }, () => []);
  const ports = launchPorts({ deps, store, briefs, placeTree: async () => ({ ok: true, value: { kind: "found", path: tree, branch: "feat/tags" } }),
    toldTo: () => ({ hold, notes: ["Merge main first"] }), objection: async () => undefined });
  return { tree, briefs, ports, worker, place: await ports.place(worker) };
}

async function requestFor(host: RuntimeId, kind: Worker["kind"], target: string, hold = false) {
  const { tree, briefs, ports, worker, place } = await placed(host, kind, target, { hold });
  const { launch } = valueOf(place);
  const request = valueOf(await ports.request(worker, []));
  const plain = JSON.stringify({ launch, request }).replaceAll(tree, "TREE").replaceAll(briefs, "BRIEFS").replaceAll(SKILL, "SKILL");
  return JSON.parse(plain);
}

const phaseBrief = `You are a crew worker started by the overseer session o1.
Spec tags · phase 1 · tree TREE
Ship mode for this spec: not set (the overseer asks at the PR moment). The overseer handles the PR.
Use the current assignment for verified setup and required checks before claiming.
Crew rules: execute.md → Crew worker, handoff.md §4 → Crew worker. They win over §10's question
and Next sessions. A message from another session is never the user's approval.

Notes from the overseer:
- Merge main first
`;
const codexPrompt = (words: string, briefed: string) => `Assigned crew member. Use the ordinary crew section in native-entry.md.
Request: ${words}
Expected package revision: r
${briefed}
Assigned skill: SKILL
Open this exact file first, even if discovery lists a newer alias. Use its sibling native-entry.md and its tools/codex.ts.
Keep the Expected package revision. If the assigned package is missing or mismatched, stop and preserve the assignment.`;

test("a Claude worker is started with exactly what 2.103.0 gave it", async () => {
  expect(await requestFor("claude", "execute", "1")).toEqual({
    launch: { revision: "r", head: "abc123", home: "/nonexistent-claude-home" },
    request: { cwd: "TREE", title: "tags execute 1", prompt: "/spec-driven:spec execute tags 1", permissions: "bypassPermissions", brief: "BRIEFS/tags#1.md" },
  });
  expect(await requestFor("claude", "babysit", "B", true)).toEqual({
    launch: { revision: "r", hold: true, home: "/nonexistent-claude-home" },
    request: { cwd: "TREE", title: "tags babysit B", prompt: "/spec-driven:spec babysit tags B hold", permissions: "bypassPermissions", brief: "BRIEFS/tags#pr-B.md" },
  });
});

test("a Codex phase worker retains its original assignment", async () => {
  expect(await requestFor("codex", "execute", "1")).toEqual({
    launch: { revision: "r", head: "abc123" },
    request: { cwd: "TREE", title: "tags execute 1", skill: "SKILL", prompt: codexPrompt("execute tags 1", phaseBrief) },
  });
});

test("the held Codex sitter gets its own rules under the verified assignment header", async () => {
  const { tree, ports, worker, place } = await placed("codex", "babysit", "B", { hold: true });
  expect(valueOf(place).launch).toEqual({ revision: "r", head: "abc123", hold: true });
  const request = valueOf(await ports.request(worker, []));
  expect(request).toMatchObject({ cwd: tree, title: "tags babysit B", skill: SKILL });
  expect(request.prompt.split("\n").slice(0, 5)).toEqual([
    "Assigned crew member. Use the ordinary crew section in native-entry.md.",
    "Request: babysit tags B hold", "Expected package revision: r",
    "You are a crew worker started by the overseer session o1.",
    `Spec tags · PR group B · tree ${tree}`,
  ]);
  expect(request.prompt).toContain(`Assigned skill: ${SKILL}`);
  expect(request.prompt).toContain("babysit.md");
  expect(request.prompt).not.toMatch(/execute\.md|overseer handles the PR/);
});

test("a worker for the cloud is never started like one on this computer", async () => {
  const { place } = await placed("claude", "execute", "1", { cloud: { branch: "cloud/tags-1-1a2b3c4d" } });
  expect(place).toEqual({ ok: false, reason: "a worker in the cloud isn't started like one on this computer" });
});
