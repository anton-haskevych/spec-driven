import type { CannedRuns } from "./stub-runner";

const url = { stdout: "https://fixture.invalid/repo" };

export const executeOrigin: CannedRuns = [
  [["git", "remote", "get-url", "--all", "origin"], url],
  [["git", "remote", "get-url", "--push", "--all", "origin"], url],
  [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
];
