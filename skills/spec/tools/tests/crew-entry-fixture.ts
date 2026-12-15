import { isDeepStrictEqual } from "node:util";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { controlCrew, type Controller, type CrewEntryPorts, type CrewRequest } from "./support/runtime/codex/crew-entry-control";
import { worldFixture } from "./crew-world-schedule-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import type { Tree } from "./tree";

export function crewFixture(tree: Tree, options: Parameters<typeof worldFixture>[1] = {}) {
  const f = worldFixture(tree, options);
  const { input, sample, choice } = f;
  const session = { source: LOCAL_CODEX, id: "controller" };
  const installation = sample.installations.find(i => i.source.runtime === "codex")!;
  installation.source.key = LOCAL_CODEX.key;
  f.deps.codex.source.key = LOCAL_CODEX.key;
  input.expected.owner.session = session;
  sample.current.owner.session = session;
  sample.caller.session = session;
  sample.inputs.snapshot.sessions = [runtimeSession(session, { cwd: input.projectDir, status: "busy" })];
  delete sample.run.overseer;
  const state = { version: "v1", active: true, transitions: 0, controllers: [structuredClone(sample.current)],
    question: "", answer: "Yes, resume with holds", request: "oversee-crew alpha" };
  const controller: Controller = {
    cwd: input.projectDir, common: input.expected.repository, origin: "fixture", originUrl: "/origin",
    owner: structuredClone(input.expected.owner), installation: structuredClone(installation),
    binding: "selected skill", originalTurn: "question", selectionId: "question",
    executionPath: installation.skill, matchesRequest: request => request === state.request,
    matchesQuestion: question => question === state.question,
    matchesAnswer: answer => answer === state.answer,
    current: async () => state.active,
  };
  const request: CrewRequest & { spec: string } = { spec: "alpha", choices: [choice], action: "resume" };
  const ports: CrewEntryPorts = {
    ...f.deps, sharedMachineDir: input.sharedMachineDir,
    async read(key, verify, target) {
      const observed = await f.deps.read(key, verify, target);
      return observed.ok ? { ok: true, value: { ...observed.value, version: state.version, controllers: state.controllers } } : observed;
    },
    async resumePaused(transition, verify) {
      if (!verify().ok || !isDeepStrictEqual(transition.expected, sample.current) || state.version !== transition.version
        || sample.state !== "paused" || state.controllers.length !== 1) return { ok: false, reason: "changed" };
      state.transitions++;
      state.version = "v2";
      sample.run.state = sample.state = "running";
      return { ok: true, value: { version: state.version } };
    },
  };
  const run = () => controlCrew(request, ports, controller, input.runner);
  async function ask() {
    const first = await run();
    if (!first.ok) throw Error(first.reason);
    if (first.value.kind !== "question") throw Error("missing approval");
    state.question = first.value.question;
    request.action = "confirm-resume";
    controller.selectionId = "answer";
    return first.value;
  }
  return { ...f, state, controller, request, ports, run, ask };
}
