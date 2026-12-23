import { expect, test } from "bun:test";
import { projectOf } from "../hub/project-id";

const idOf = (origin?: string) => projectOf(origin, "/work/app/.git").id;

test("every way to write one origin gives one id, without the user or token in it", () => {
  for (const origin of ["git@github.com:Org/App.git", "ssh://git@github.com/org/app", "ssh://git@github.com:22/org/app.git", "https://github.com/org/app/",
    "https://anton:ghp_secret@github.com/org/app.git", "git://github.com/org/app.git", "ssh://git@github.com:org/app.git", "github.com:org/app"])
    expect(idOf(origin), origin).toBe("github.com/org/app");
});

test("different projects stay apart", () => {
  const ids = ["https://github.com/org/app", "https://github.com/org/app2", "https://gitlab.com/org/app", "https://git.example.com:8443/org/app",
    "https://git.example.com/org/app", "/srv/git/app.git", "/srv/git/App.git", undefined].map(idOf);
  expect(new Set(ids).size).toBe(ids.length);
});

test("a folder as origin is one id however it is written, and no origin means this clone alone", () => {
  expect(idOf("file:///work/origin.git")).toBe("/work/origin.git");
  expect(idOf("../origin.git")).toBe("/work/origin.git");
  expect(projectOf(undefined, "/work/app/.git")).toEqual({ id: "/work/app/.git" });
});
