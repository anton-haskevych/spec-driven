export interface TreeName {
  branch: string;
  folder: string;
}

// One tree per spec PR group. `-pr-` matches the branches already in use (feat/spec-board-pr-b).
export function treeName(spec: string, prGroup?: string): TreeName {
  const folder = prGroup === undefined ? spec : `${spec}-pr-${prGroup.toLowerCase()}`;
  return { branch: `feat/${folder}`, folder };
}

// The own tree of one setup or check phase. Ids like 9.10 stay as they are written.
export function workTreeName(spec: string, phase: string): TreeName {
  return { branch: `work/${spec}/${phase}`, folder: `${spec}-work-${phase}` };
}

const SPEC_BRANCH = /^feat\/(.+?)(?:-pr-[a-z0-9]+)?$/;
// A shared branch cut again after a release: the spec, then the start of the commit it was cut from.
const CONTINUED_BRANCH = /^crew\/(.+)-[0-9a-f]{12}$/;

export const continuedSpec = (branch: string): string | undefined => CONTINUED_BRANCH.exec(branch)?.[1];

const WORK_BRANCH = /^work\/([^/]+)\/[^/]+$/;

const LANE = /-pr-[a-z0-9]+$/;

// The spec whose lanes meet on this branch, or could. A lane's own branch never is one, nor that of a setup or check phase.
export function sharedBranchSpec(branch: string): string | undefined {
  return LANE.test(branch) || WORK_BRANCH.test(branch) ? undefined : specOfBranch(branch);
}

export function specOfBranch(branch: string): string | undefined {
  return SPEC_BRANCH.exec(branch)?.[1] ?? WORK_BRANCH.exec(branch)?.[1] ?? continuedSpec(branch);
}
