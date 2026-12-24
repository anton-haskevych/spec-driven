import { expect, test } from "bun:test";
import { publishedOr } from "../commands/published-status";
import { crewDepsOn } from "./crew-fake-deps";
import { stubRunner } from "./stub-runner";
import { createTree } from "./tree";

const cwd = "/fixture";
const deps = crewDepsOn(stubRunner([]));
const ordinary = async () => "ordinary";

test("the context stdin entry keeps the Codex guard and stops on unavailable Claude evidence", () => {
  const tree = createTree();
  try {
    const invoke = (request: string, thread = "") => Bun.spawnSync([process.execPath, import.meta.dir + "/../spec.ts", "context", "-"], {
      cwd: tree.root, stdin: Buffer.from(request + "\n"),
      env: { HOME: tree.root, PATH: tree.root, CODEX_HOME: tree.root, CODEX_THREAD_ID: thread },
    });
    for (const [request, thread, refusal] of [
      ["status alpha --published", "thread", "Codex requires the packaged native entry"],
      ["status alpha --published --local", "", "--published requires non-local named status"],
      ["status alpha --published", "", "published status refused"],
    ] as const) {
      const child = invoke(request, thread);
      expect(child.exitCode).toBe(1);
      expect(child.stdout.toString()).toContain(refusal);
      expect(child.stdout.toString()).not.toContain("<spec-pack");
    }
  } finally { tree.cleanup(); }
});

test("a request accepts explicit status through interpolation, alias expansion and split arguments", async () => {
  for (const args of [
    ["status alpha phase 2a --published\n"],
    ["alpha --published phase-2a STATUS!"],
    ["status", "--published", "alpha", "2a"],
  ]) {
    const result = await publishedOr(cwd, ["context", ...args], ordinary, deps, async (dir, request) => {
      expect([dir, request]).toEqual([cwd, { spec: "alpha", phase: "2a" }]);
      return { ok: true, value: "published pack" };
    });
    expect(result).toBe("published pack");
  }
});

test("ordinary context and unrelated tools retain the legacy route", async () => {
  for (const args of [
    ["context", "status alpha"], ["context", "alpha status"], ["context", "status alpha --local"],
    ["context", "status"], ["context", "published"], ["context", "execute alpha phase 1"],
    ["context", "idea change the --published-field"], ["question", "answer", "alpha", "--published"],
  ]) {
    expect(await publishedOr(cwd, args, ordinary, deps, async () => { throw Error("unexpected read"); })).toBe("ordinary");
  }
});

test("malformed published requests reach neither the managed reader nor ordinary dispatch", async () => {
  let reads = 0;
  for (const raw of [
    "status --published", "status alpha --local --published", "alpha --published --local status",
    "status alpha --published --published", "status ../alpha --published", "status alpha 2 3 --published",
    "status alpha --published=true", "status alpha --published --json", "alpha --published",
    "resume alpha --published", "execute alpha --published status", "status alpha --published handoff",
  ]) {
    await expect(publishedOr(cwd, ["context", raw], ordinary, deps, async () => {
      reads++;
      return { ok: true, value: "unexpected" };
    })).rejects.toThrow();
  }
  expect(reads).toBe(0);
});

test("a failed published read never substitutes the checkout or infers another target", async () => {
  const args = ["context", "status 2fa --published"];
  await expect(publishedOr(cwd, args, ordinary, deps, async (_, request) => {
    expect(request.spec).toBe("2fa");
    expect(request.phase).toBeUndefined();
    return { ok: false, reason: "native coverage unavailable" };
  })).rejects.toThrow("published status refused: native coverage unavailable");
  await expect(publishedOr(cwd, args, ordinary, deps, async () => { throw Error("interrupted"); })).rejects.toThrow("interrupted");
});
