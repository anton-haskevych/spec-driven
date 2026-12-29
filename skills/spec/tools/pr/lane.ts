import type { SpecLayout } from "./groups";

// The group whose branch this is, when it is a lane: spec-branch mode, cut from feat/<spec>, not shipping alone.
export function laneOf(layout: SpecLayout, branch: string): string | undefined {
  if (layout.mode !== "spec-branch") return undefined;
  return [...layout.groups].find(([, group]) => group.branch === branch && group.base.kind === "spec-branch")?.[0];
}
