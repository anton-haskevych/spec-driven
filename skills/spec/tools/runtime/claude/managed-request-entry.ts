// bun --preload "$tools/runtime/claude/managed-request-entry.ts" "$tools/spec.ts" context -
// This standalone preload can ask questions only. Confirmation requires a controller-owned approval port.
import { serveClaudeManagedRequest } from "./managed-request";

await serveClaudeManagedRequest();
