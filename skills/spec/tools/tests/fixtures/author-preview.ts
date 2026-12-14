// Controller setup only. The native author runs installed-author-local.ts in the printed root's pilot.
import { realpathSync } from "node:fs";
import { repoWithOrigin } from "../git-repo";
import { isolatedGit, seedAuthorPreview } from "../installed-author-fixture";

if (import.meta.main) {
  if (Bun.argv.length !== 3 || Bun.argv[2] !== "--disposable") throw Error("Expected --disposable");
  isolatedGit();
  const repo = repoWithOrigin("spec-author-");
  try {
    seedAuthorPreview(repo, repo.clone("pilot"));
    console.log(realpathSync(repo.root));
  } catch (error) {
    repo.cleanup();
    throw error;
  }
}
