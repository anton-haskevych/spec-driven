import { parseFrontmatter, stringField } from "../../core/frontmatter";
import { isCalendarDay } from "../../core/schedule";
import { REVIEWERS } from "./personas";

type SelectedPersona = (role: string, path: string, id: string, outcome: string) => boolean;

export function reviewerKey(id: string): string {
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$|^[a-f0-9]{32}$/i.test(id)
    ? id.replaceAll("-", "").toLowerCase() : id;
}

export function reviewEvidence(path: string, text: string, selected: SelectedPersona): boolean {
  if (text.includes("\0")) return false;
  const parsed = parseFrontmatter(text);
  if (parsed.kind !== "ok" || !stringField(parsed.data, "spec-phase-at-review")) return false;
  const { date, slug, agents } = parsed.data;
  if (typeof date !== "string" || !isCalendarDay(date) || typeof slug !== "string"
    || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || path !== `reviews/${date}-${slug}.md`) return false;
  const { specialists, forks, findings } = reviewSections(parsed.body);
  return findings && Array.isArray(agents) && coverageMatches(specialists, agents, selected) && recordedForks(forks);
}

function plainText(children: string): string {
  const text = children.replaceAll(/\p{Default_Ignorable_Code_Point}/gu, "");
  if (!text.includes("<")) return text.trim();
  return new HTMLRewriter()
    .on("*", { element(node) { node.remove(); } })
    .onDocument({ comments(comment) { comment.remove(); } })
    .transform(text).trim();
}

function reviewSections(body: string) {
  let section = "";
  let findings = false;
  const forks: string[] = [];
  const consumeOnce = (children: string) => {
    const row = plainText(children);
    if (section === "Forks put to the user" && row) forks.push(row);
    if (section === "Findings" && row) findings = true;
    return "";
  };
  const omitInline = () => section === "Summary" ? "\n" : "";
  const rendered = Bun.markdown.render(body, {
    heading(children, meta) {
      if (meta.level === 2) section = children.trim();
      return "";
    },
    image: omitInline,
    strikethrough: omitInline,
    blockquote: () => "",
    code: (children) => section === "Summary" ? "\n" : children,
    listItem(children, meta) {
      if (section === "Summary") {
        if (meta.depth || meta.ordered || meta.checked !== undefined || children.includes("\n")) return "";
        const row = children.trim();
        return row.startsWith("Specialist |") ? `\0${row}\0` : "";
      }
      if (meta.checked !== false || section === "Findings") return consumeOnce(children);
      if (section === "Forks put to the user") forks.push("");
      return "";
    },
    paragraph: (children) => section === "Summary" ? children : consumeOnce(children),
  });
  const specialists = rendered.split("\0").filter((_, index) => index % 2 === 1);
  return { specialists, forks, findings };
}

function coverageMatches(rows: string[], agents: unknown[], selected: SelectedPersona): boolean {
  const remaining = new Set<string>(REVIEWERS);
  const ids = new Set<string>();
  const responded = new Set<string>();
  for (const row of rows) {
    const [, role, id, outcome, path, ...extra] = row.split("|").map((part) => part.trim());
    if (!role || !remaining.delete(role) || !id || !outcome || !path || extra.length || !selected(role, path, id, outcome)) return false;
    if (id !== "-") {
      const key = reviewerKey(id);
      if (/[<>\s\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(id) || ids.has(key)) return false;
      ids.add(key);
    }
    if (["sound", "fix-then-proceed", "rethink"].includes(outcome)) {
      if (id === "-") return false;
      responded.add(role);
    } else if (!["missing", "empty", "timeout", "failed", "idle"].includes(outcome)) return false;
  }
  return remaining.size === 0 && agents.length === responded.size
    && agents.every((agent) => typeof agent === "string" && responded.delete(agent));
}

function recordedForks(rows: string[]): boolean {
  if (rows.length === 1 && rows[0] === "none") return true;
  return rows.length > 0 && rows.every((row) => {
    const [status, question, answer, ...extra] = row.split("|").map((part) => part.trim());
    return !!status && ["answered", "delegated", "deferred"].includes(status) && !!question && !!answer && !extra.length;
  });
}
