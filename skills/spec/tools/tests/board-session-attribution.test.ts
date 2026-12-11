import { expect, test } from "bun:test";
import { attributeSessionWork, type SessionAttributionScope } from "../board/session-attribution";

const focus = new Set(["alpha", "beta"]);
const scope: SessionAttributionScope = {
  nodes: new Map(["alpha", "beta", "plain"].map((name) => [name, {}])),
  worktreePaths: ["/repo", "/repo/nested", "/wt/a", "/wt/ab", "/wt/clean"],
  workspaces: [
    { path: "/repo", isMain: true, states: new Map([["alpha", {}]]) },
    { path: "/repo/nested", isMain: false, states: new Map([["beta", {}]]) },
    { path: "/wt/a", isMain: false, states: new Map([["alpha", {}]]) },
    { path: "/wt/ab", isMain: false, states: new Map([["alpha", {}], ["beta", {}]]) },
  ],
};

test("scope precedes claimed-spec resolution and includes clean registered trees", () => {
  const foreign = { cwd: "/repo-other", name: "alpha execute 1" };
  const clean = { cwd: "/wt/clean/src" };
  const resolved: string[] = [];
  const result = attributeSessionWork([foreign, clean], scope, focus, (session) => {
    resolved.push(session.cwd);
    return undefined;
  });
  expect(resolved).toEqual([clean.cwd]);
  expect(result.bySpec.size).toBe(0);
  expect(result.unattributed).toEqual([clean]);
  expect(result.unattributed[0]).toBe(clean);
});

test("claim then known launch title then tree precedence retains non-focus blocking", () => {
  const claimed = { cwd: "/wt/a", name: "alpha execute 1", claim: "beta" };
  const nonfocus = { ...claimed, claim: "plain" };
  const titled = { cwd: "/wt/a", name: "beta resume" };
  const unknown = { cwd: "/wt/a", name: "ghost execute 1" };
  const sessions: { cwd: string; name?: string; claim?: string }[] = [claimed, nonfocus, titled, unknown];
  const result = attributeSessionWork(sessions, scope, focus, (session) => session.claim);
  expect(result.bySpec.get("beta")).toEqual([claimed, titled]);
  expect(result.bySpec.get("beta")?.[0]).toBe(claimed);
  expect(result.bySpec.get("alpha")).toEqual([unknown]);
  expect(result.unattributed).toEqual([nonfocus]);
});

test("tree fallback uses deepest ownership, excludes main and ambiguity, and keeps every observation", () => {
  const main = { cwd: "/repo/src" };
  const ambiguous = { cwd: "/wt/ab" };
  const nested = { cwd: "/repo/nested/src" };
  const first = { cwd: "/wt/a" };
  const second = { cwd: "/wt/a/src" };
  const result = attributeSessionWork([main, ambiguous, nested, first, second], scope, focus, () => undefined);
  expect(result.bySpec.get("beta")).toEqual([nested]);
  expect(result.bySpec.get("alpha")).toEqual([first, second]);
  expect(result.unattributed).toEqual([main, ambiguous]);
});
