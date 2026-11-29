import { describe, expect, test } from "bun:test";
import { previewPaths } from "../core/preview-paths";

describe("previewPaths", () => {
  test("names up to three paths, then an ellipsis", () => {
    expect(previewPaths(["a"])).toBe("a");
    expect(previewPaths(["a", "b", "c"])).toBe("a, b, c");
    expect(previewPaths(["a", "b", "c", "d"])).toBe("a, b, c, …");
  });
});
