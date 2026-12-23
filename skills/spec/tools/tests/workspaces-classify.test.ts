import { expect, test } from "bun:test";
import { classifyWorkspace, type MergeBase } from "../workspaces/classify";
import type { Workspace } from "../workspaces/list";

const folder = (overrides: Partial<Workspace> = {}): Workspace => ({ path: "/w/a", head: "head", branch: "a", detached: false, locked: false, prunable: false, isMain: false, ...overrides });
const kind = (workspace: Workspace, base: MergeBase, held: string[] = []) => classifyWorkspace(workspace, base, new Set(held)).kind;

test("a folder is merged once main holds its commit, unless it is the main one or somebody holds it", () => {
  expect(kind(folder(), { commit: "older" })).toBe("live");
  expect(kind(folder(), { commit: "head" })).toBe("merged");
  expect(kind(folder({ isMain: true }), { commit: "head" })).toBe("live");
  expect(kind(folder(), { commit: "head" }, ["/w/a"])).toBe("live");
});

test("without a shared history nobody can say what a folder changed, even when somebody holds it", () => {
  expect(kind(folder(), "none", ["/w/a"])).toBe("unknown-base");
  expect(kind(folder(), "unreadable", ["/w/a"])).toBe("unreadable");
});
