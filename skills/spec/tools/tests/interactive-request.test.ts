import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { parseInteractiveRequest, runInteractiveRequest } from "../launch/interactive-request";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { stubRunner } from "./stub-runner";

const launch = ["launch", "execute", "checkout", "2a"];

test("a launch, its reply and reconciliation bind the same exact skill request", () => {
  for (const stage of ["question", "reply", "reconcile"] as const) {
    for (const host of [undefined, "claude", "codex"] as const) {
      const command = [...launch, ...(host ? ["--host", host] : [])];
      const argv = [...(stage === "question" ? [] : [stage]), ...command];
      expect(parseInteractiveRequest(argv)).toEqual({
        stage, text: command.join(" "), spec: "checkout", phase: "2a", ...(host && { host }),
      });
    }
  }
});

test("unsupported overrides, implied approvals and arbitrary placement stay outside launch", async () => {
  const calls: string[] = [];
  async function trap(): Promise<never> {
    calls.push("read");
    throw Error("unexpected discovery");
  }
  const readers: RestartCatalogs = { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } };
  const terminal = stubRunner([]);
  for (const argv of [
    [], ["reply"], ["execute", "checkout", "2a"], ["launch", "execute", "checkout", "phase-2a"],
    ["launch", "execute", "../checkout", "2a"], ["launch", "execute", "checkout", "2a "],
    ["launch", "resume", "checkout", "2a"], ["launch", "babysit", "checkout", "A", "hold"],
    ["reply", "reply", ...launch], ["reconcile", "reply", ...launch], ["reply", ...launch, "Yes, launch"],
    [...launch, "hold"], [...launch, "--host=claude"], [...launch, "--host", "unknown"],
    [...launch, "--host", "claude", "--host", "codex"], [...launch, "--host", "CLAUDE"],
    ...["--cwd", "--source", "--approve", "--thread", "--turn", "--receipt", "--generation", "--bg", "--brief",
      "--model", "--permission-mode"].map(flag => [...launch, flag, "override"]),
  ]) {
    expect(parseInteractiveRequest(argv)).toBeUndefined();
    expect(await runInteractiveRequest(argv, readers, terminal)).toMatchObject({ ok: false, status: "blocked" });
  }
  expect(calls).toBeEmpty();
  expect(terminal.calls).toBeEmpty();
});
