import { dirname, resolve } from "node:path";

export interface Project {
  id: string;
  // Absent when the clone has no origin.
  remote?: string;
}

const SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;
const SSH_SHORTHAND = /^(?:[^/@]+@)?([^/:]+|\[[\da-f:]+\]):(?!\/\/)(.+)$/i;
const DEFAULT_PORTS: Record<string, string> = { "ssh:": "22", "https:": "443", "http:": "80", "git:": "9418" };

// Every clone of one project gets the same id, however its origin is written. User names, passwords and tokens are
// left out, because the id is stored.
export function projectOf(origin: string | undefined, commonDir: string): Project {
  if (!origin) return { id: commonDir };
  const remote = URL.canParse(origin) && SCHEME.test(origin) ? fromUrl(origin) : fromShorthand(origin.replace(SCHEME, "")) ?? resolve(dirname(commonDir), origin);
  return { id: remote, remote };
}

function fromUrl(origin: string): string {
  const url = new URL(origin);
  if (url.protocol === "file:") return resolve(decodeURIComponent(url.pathname));
  const port = url.port && url.port !== DEFAULT_PORTS[url.protocol] ? `:${url.port}` : "";
  return address(url.hostname + port, url.pathname);
}

function fromShorthand(origin: string): string | undefined {
  const [, host, path] = SSH_SHORTHAND.exec(origin) ?? [];
  return host && path ? address(host, path) : undefined;
}

// Git hosts treat upper and lower case as the same project.
function address(host: string, path: string): string {
  return `${host}/${path.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "")}`.toLowerCase();
}
