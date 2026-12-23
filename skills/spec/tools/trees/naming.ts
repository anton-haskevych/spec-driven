export interface TreeName {
  branch: string;
  folder: string;
}

// One tree per spec PR group. `-pr-` matches the branches already in use (feat/spec-board-pr-b).
export function treeName(spec: string, prGroup?: string): TreeName {
  const folder = prGroup === undefined ? spec : `${spec}-pr-${prGroup.toLowerCase()}`;
  return { branch: `feat/${folder}`, folder };
}

const SPEC_BRANCH = /^feat\/(.+?)(?:-pr-[a-z0-9]+)?$/;
// A shared branch cut again after a release: the spec, then the start of the commit it was cut from.
const CONTINUED_BRANCH = /^crew\/(.+)-[0-9a-f]{12}$/;

export function specOfBranch(branch: string): string | undefined {
  return (SPEC_BRANCH.exec(branch) ?? CONTINUED_BRANCH.exec(branch))?.[1];
}
