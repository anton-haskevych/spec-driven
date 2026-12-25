import type { RecordView } from "../record/view";
import { deliveryBranch } from "./docs/pr-doc";
import { readSpecDoc } from "./docs/spec-doc";

const SPEC_DOC = /^specs\/[^/]+\/spec\.json$/;

// The branches that the lanes of a spec are merged into, of every spec that has one now.
export function sharedBranches(view: RecordView): string[] {
  return view.paths().filter((path) => SPEC_DOC.test(path)).flatMap((path) => {
    const spec = readSpecDoc(view.doc(path)).doc;
    return spec?.specBranch ? [deliveryBranch(spec.name, spec.specBranch)] : [];
  });
}
