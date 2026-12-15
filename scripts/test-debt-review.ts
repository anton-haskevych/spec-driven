import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { isRecord } from "../skills/spec/tools/core/frontmatter";
import { renderChecklist, type Measurement } from "../skills/spec/tools/tests/real-git/debt-checklist";
import { scanDebt } from "../skills/spec/tools/tests/real-git/debt-scan";

function measured(row: unknown): row is Measurement {
  return isRecord(row) && typeof row.path === "string" && typeof row.source === "string"
    && typeof row.ms === "number" && Number.isFinite(row.ms) && row.ms >= 0
    && (row.caller === undefined || typeof row.caller === "string")
    && (row.failed === undefined || typeof row.failed === "boolean");
}

const [output, input] = process.argv.slice(2);
if (!output?.endsWith(".md") || resolve(output).startsWith(resolve("skills") + "/"))
  throw Error("Choose a Markdown checklist outside shipped skills");
const measurements: unknown = input ? JSON.parse(readFileSync(input, "utf8")) : [];
if (!Array.isArray(measurements) || !measurements.every(measured)) throw Error("Invalid measurement rows");
const previous = existsSync(output) ? readFileSync(output, "utf8") : "";
const checklist = renderChecklist(scanDebt(process.cwd()), previous, measurements);
writeFileSync(output, checklist);
