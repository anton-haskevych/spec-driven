import { isOffLimits } from "../core/off-limits";
import { projectCrews } from "../crew/project-crews";
import { executionDeps } from "./crew/runtime";
import { resumeStarts } from "./resume-starts";
import { systemRunner } from "../core/run";
import { openHub } from "../hub/open";
import { deliverDocuments } from "../publish/delivery";

const project = Bun.argv[2];
const opened = openHub();
if (project && opened.ok) {
  const hub = opened.value;
  try {
    for (let round = 0; round < 30; round++) {
      const retry = deliverDocuments(hub, project, systemRunner);
      const roots = hub.db
        .query<{ root: string }, [string]>("SELECT DISTINCT json_extract(request,'$.root') AS root FROM document_starts WHERE project=? AND result IS NULL")
        .all(project);
      let starting = false;
      for (const { root } of roots) {
        if (isOffLimits(root, systemRunner)) continue;
        const crews = projectCrews(hub, root, systemRunner, Date.now);
        if (crews.ok && crews.value.project === project) starting = (await resumeStarts(hub, project, executionDeps(), crews.value, root)) || starting;
      }
      if (!retry && !starting) break;
      await Bun.sleep(Math.min(60000, 1000 * 2 ** round));
    }
  } finally {
    hub.close();
  }
}
