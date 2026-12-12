import type { ReadSpecFile } from "../core/spec-state";

export interface Reference {
  name: string;
  text?: string;
  problem?: string;
}

export interface PackReferences {
  ledgerIndex: Reference;
  codeMap: Reference;
  instructions: Reference;
  stable: readonly Reference[];
}

export function loadPackReferences(read: ReadSpecFile): PackReferences {
  function load(name: string): Reference {
    try {
      return { name, text: read(name) };
    } catch (error) {
      return { name, problem: error instanceof Error ? error.message : String(error) };
    }
  }

  return {
    ledgerIndex: load("ledger/INDEX.md"),
    codeMap: load("code-map.md"),
    instructions: load("CLAUDE.md"),
    stable: ["design.md", "technical.md"].map(load),
  };
}

export function locationOf({ name, problem }: Reference): string {
  return problem ? `${name} (${problem.slice(0, 200)})` : name;
}
