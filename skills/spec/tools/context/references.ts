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
      const text = read(name);
      return { name, text: text?.trim() ? text : undefined };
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

export function workerReferences(references: PackReferences["stable"]): string {
  return ["### Stable sources · read applicable sections, the whole file when scope is broad or uncertain",
    ...references.map(ref => {
      if (!ref.text?.trim()) return "Missing — " + locationOf(ref) + ". Stop until available.";
      const digest = Bun.CryptoHasher.hash("sha256", ref.text, "hex");
      const headings = ref.text.split("\n").flatMap((line, i) => /^#{2,3}\s/.test(line) ? [String(i + 1) + " " + line] : []);
      return ["Linked — " + ref.name + " sha256:" + digest, ...headings].join("\n");
    })].join("\n");
}
