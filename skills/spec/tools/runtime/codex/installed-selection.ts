import type { SessionRef } from "../sessions";
import type { WriterSelectionPort } from "./writer-selection";

export interface InstalledSelection extends WriterSelectionPort {
  cwd: string;
  expectedOwn: SessionRef;
  executionPath: string;
}
