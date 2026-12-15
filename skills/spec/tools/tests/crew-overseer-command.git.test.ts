import { ordinaryChecks } from "./crew-ordinary-git";
import { isolatedRunner, repoWithOrigin } from "./git-repo";

ordinaryChecks(repoWithOrigin, isolatedRunner);
