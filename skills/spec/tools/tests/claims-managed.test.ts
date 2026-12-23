import { expect, test } from "bun:test";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import { strictRunner } from "./stub-runner";

test("origin requires a single identical destination, including every push URL", () => {
  for (const [fetch, push] of [["a", "b"], ["a", "a\nb"], ["a\nb", "a\nb"], ["", ""], ["a", "a\n\n"]]) {
    const runner = strictRunner([
      [["git", "remote"], { stdout: "origin" }],
      [["git", "remote", "get-url", "--all", "origin"], { stdout: fetch }],
      [["git", "remote", "get-url", "--push", "--all", "origin"], { stdout: push }],
    ]);
    expect(claimOriginKey(gitAt("/repo", runner)).ok).toBe(false);
  }
});

test("origin keys preserve network transports and refuse ambiguous local URLs without disclosing credentials", () => {
  const key = (url: string) => claimOriginKey(gitAt("/repo", strictRunner([
    [["git", "remote"], { stdout: "origin" }],
    [["git", "remote", "get-url", "--all", "origin"], { stdout: url }],
    [["git", "remote", "get-url", "--push", "--all", "origin"], { stdout: url }],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
  ])));
  for (const url of ["https://example.org/project.git", "git@example.org:project.git", "ssh://git@example.org/project.git"]) {
    expect(key(url)).toMatchObject({ ok: true, value: expect.stringMatching(/^[a-f0-9]{64}$/) });
  }
  for (const url of ["file:../origin.git", "file://user:secret@example.org/origin.git", "~/origin.git", "helper::secret",
    "https://user:secret@example.org/project.git", "https://example.org/project.git?token=secret", "helper://secret"]) {
    const result = key(url);
    expect(result.ok).toBeFalse();
    expect(JSON.stringify(result)).not.toContain("secret");
  }
});
