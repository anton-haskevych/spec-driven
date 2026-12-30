import type { Database } from "bun:sqlite";

// The documents a spec's facts are searched in. Of a guide and a phase only the frontmatter says anything about another spec.
export type Part = "guide" | "phase" | "progress" | "map";

const PATHS: Record<Part, { like: string; is: RegExp; frontmatter: boolean }> = {
  guide: { like: "%docs/specs/%/CLAUDE.md", is: /docs\/specs\/[^/]+\/CLAUDE\.md$/, frontmatter: true },
  phase: { like: "%docs/specs/%/phases/%.md", is: /docs\/specs\/[^/]+\/phases\/.+\.md$/, frontmatter: true },
  progress: { like: "%docs/specs/%/progress.md", is: /docs\/specs\/[^/]+\/progress\.md$/, frontmatter: false },
  map: { like: "%docs/specs/%/code-map.md", is: /docs\/specs\/[^/]+\/code-map\.md$/, frontmatter: false },
};

export interface Found { path: string; text: string }

// Spec documents by path from the project's folder, wherever they are kept.
export interface DocTexts {
  paths(): readonly string[];
  read(paths: readonly string[]): Map<string, string>;
  // The documents of this kind that hold one of the words.
  holding(part: Part, words: readonly string[]): Found[];
}

export function textsInMemory(files: ReadonlyMap<string, string | null>): DocTexts {
  return {
    paths: () => [...files.keys()],
    read: paths => new Map(paths.flatMap((path): [string, string][] => {
      const text = files.get(path);
      return text == null ? [] : [[path, text]];
    })),
    holding(part, words) {
      const { is, frontmatter } = PATHS[part];
      return [...files].flatMap(([path, text]) => {
        if (text === null || !is.test(path)) return [];
        const searched = frontmatter ? headOf(text) : text;
        return words.some(word => searched.includes(word)) ? [{ path, text: searched }] : [];
      });
    },
  };
}

// Within one read of the hub, so nothing changes between two questions.
export function textsInHub(db: Database, project: string, prefix: string): DocTexts {
  const inProject = (path: string) => path.startsWith(prefix) ? [path.slice(prefix.length)] : [];
  return {
    paths: () => db.query<{ path: string }, [string]>("SELECT path FROM main_documents WHERE project = ?").all(project).flatMap(({ path }) => inProject(path)),
    read: paths => new Map(db.query<Found, [string, string]>(
      "SELECT path, body AS text FROM main_documents WHERE project = ? AND body IS NOT NULL AND path IN (SELECT value FROM json_each(?))")
      .all(project, JSON.stringify(paths.map(path => prefix + path))).flatMap(({ path, text }) => inProject(path).map((own): [string, string] => [own, text]))),
    holding(part, words) {
      const { like, is, frontmatter } = PATHS[part];
      if (!words.length) return [];
      const found = db.query<Found, [string, string, string]>(`SELECT path, text FROM (
        SELECT path, ${frontmatter ? HEAD : "body"} AS text FROM main_documents WHERE project = ? AND path LIKE ?
      ) WHERE EXISTS (SELECT 1 FROM json_each(?) WHERE instr(text, value) > 0)`).all(project, like, JSON.stringify(words));
      return found.flatMap(({ path, text }) => inProject(path).filter(own => is.test(own)).map(own => ({ path: own, text })));
    },
  };
}

// `changed`: what this checkout has instead. Undefined: it removed the file.
export function withChanges(main: DocTexts, changed: ReadonlyMap<string, string | undefined>): DocTexts {
  if (!changed.size) return main;
  const here = textsInMemory(new Map([...changed].flatMap(([path, text]): [string, string][] => text === undefined ? [] : [[path, text]])));
  const untouched = (path: string) => !changed.has(path);
  return {
    paths: () => [...main.paths().filter(untouched), ...here.paths()],
    read: paths => new Map([...main.read(paths.filter(untouched)), ...here.read(paths)]),
    holding: (part, words) => [...main.holding(part, words).filter(({ path }) => untouched(path)), ...here.holding(part, words)],
  };
}

const CLOSING = "\n---";
const OPENING_LENGTH = 3;

// Everything when the frontmatter has no plain end: searching too much is harmless.
function headOf(text: string): string {
  const end = text.indexOf(CLOSING, OPENING_LENGTH);
  return end < 0 ? text : text.slice(0, end);
}

const HEAD = `CASE instr(substr(body, ${OPENING_LENGTH + 1}), char(10) || '---') WHEN 0 THEN body
  ELSE substr(body, 1, instr(substr(body, ${OPENING_LENGTH + 1}), char(10) || '---') + ${OPENING_LENGTH - 1}) END`;
