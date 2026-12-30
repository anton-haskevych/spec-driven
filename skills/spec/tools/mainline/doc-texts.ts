import type { Database } from "bun:sqlite";

// Spec documents by path from the project's folder, wherever they are kept.
export interface DocTexts {
  paths(): readonly string[];
  read(paths: readonly string[]): Map<string, string>;
  // Those of these documents that hold one of the words.
  holding(paths: readonly string[], words: readonly string[]): Map<string, string>;
}

// With more words, reading the texts once is cheaper than having SQLite go through all of them for each word.
const SEARCHED_IN_SQL = 2;

const thatHold = (texts: ReadonlyMap<string, string>, words: readonly string[]) => new Map([...texts].filter(([, text]) => words.some(word => text.includes(word))));

export function textsInMemory(files: ReadonlyMap<string, string | null>): DocTexts {
  const read = (paths: readonly string[]) => new Map(paths.flatMap((path): [string, string][] => {
    const text = files.get(path);
    return text == null ? [] : [[path, text]];
  }));
  return {
    paths: () => [...files.keys()],
    read,
    holding: (paths, words) => thatHold(read(paths), words),
  };
}

// Within one read of the hub, so nothing changes between two questions.
export function textsInHub(db: Database, project: string, prefix: string): DocTexts {
  function rows(paths: readonly string[], condition: string, words: readonly string[]): Map<string, string> {
    if (!paths.length) return new Map();
    const found = db.query<{ path: string; body: string }, string[]>(`SELECT path, body FROM main_documents
      WHERE project = ? AND path IN (SELECT value FROM json_each(?)) AND ${condition}`).all(project, JSON.stringify(paths.map(path => prefix + path)), ...words);
    return new Map(found.map(({ path, body }) => [path.slice(prefix.length), body]));
  }
  const read = (paths: readonly string[]) => rows(paths, "body IS NOT NULL", []);
  return {
    read,
    paths: () => db.query<{ path: string }, [string]>("SELECT path FROM main_documents WHERE project = ?").all(project)
      .flatMap(({ path }) => path.startsWith(prefix) ? [path.slice(prefix.length)] : []),
    holding(paths, words) {
      if (words.length > SEARCHED_IN_SQL) return thatHold(read(paths), words);
      return words.length ? rows(paths, `(${words.map(() => "instr(body, ?) > 0").join(" OR ")})`, words) : new Map();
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
    holding: (paths, words) => new Map([...main.holding(paths.filter(untouched), words), ...here.holding(paths, words)]),
  };
}
