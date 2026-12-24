import { describe, expect, test } from "bun:test";
import { docOwner, splitUncommitted } from "../close/paths";

describe("splitUncommitted", () => {
  test("this spec's folder and named extras, other specs' docs, and code", () => {
    const paths = ["docs/specs/x/design.md", "docs/specs/_backlog/idea.md", "docs/specs/y/CLAUDE.md", "docs/specs/_ledger/g.md", "docs/journals/a.md", "src/a.ts"];
    expect(splitUncommitted(paths, "docs/specs/x/", ["docs/specs/_backlog/idea.md", "docs/journals/a.md"])).toEqual({
      mine: ["docs/specs/x/design.md", "docs/specs/_backlog/idea.md"],
      otherDocs: ["docs/specs/y/CLAUDE.md", "docs/specs/_ledger/g.md"],
      journals: ["docs/journals/a.md"],
      code: ["src/a.ts"],
    });
  });

  test("a new folder entry is this spec's when it holds the spec's folder or lies inside it", () => {
    expect(splitUncommitted(["docs/", "docs/specs/x/research/"], "docs/specs/x/", []).mine).toEqual(["docs/", "docs/specs/x/research/"]);
    expect(splitUncommitted(["docs/specs/y/"], "docs/specs/x/", []).otherDocs).toEqual(["docs/specs/y/"]);
  });
});

describe("docOwner", () => {
  test("names the spec, or keeps the path for a doc no spec owns", () => {
    expect(docOwner("docs/specs/goal-paths/design.md")).toBe("goal-paths");
    expect(docOwner("landing/docs/specs/b/CLAUDE.md")).toBe("b");
    expect(docOwner("docs/specs/_ledger/g.md")).toBe("docs/specs/_ledger/g.md");
  });
});
