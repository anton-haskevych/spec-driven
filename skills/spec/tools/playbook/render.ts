import { clip } from "../context/text";
import { PLAYBOOK_DIR, type Playbook } from "./playbooks";

const PLAYBOOK_LIMIT = 4000;
const PACK_LIMIT = 3000;
const HEADING = `### Playbooks (${PLAYBOOK_DIR})`;

export function renderPlaybooks(playbooks: readonly Playbook[]): string {
  const sections = playbooks.map(({ name, body }) => `#### ${name}\n${clip(body, PLAYBOOK_LIMIT, `${PLAYBOOK_DIR}/${name}.md`)}`);
  return `${HEADING}\n${sections.join("\n\n")}`;
}

export function renderOrientationPlaybooks(playbooks: readonly Playbook[]): string[] {
  return playbooks.length ? [clip(renderPlaybooks(playbooks), PACK_LIMIT, PLAYBOOK_DIR + "/")] : [];
}

export function renderExecutePlaybooks(books: readonly Playbook[], override?: string, unresolved = false): string {
  const warnings = [];
  const named = override && override.length <= 250 ? override + ".md" : "the playbook named in the phase entry";
  if (override && !books.some((book) => book.name === override)) {
    const location = override.length <= 250 ? `${PLAYBOOK_DIR}/${named}` : named;
    warnings.push(`Missing — ${location}. Stop until available.`);
  }
  if (unresolved) warnings.push("Partial — verify playbook matches against CLAUDE.md frontmatter before acting.");
  const header = [HEADING, ...warnings].join("\n");
  const full = warnings.length ? header : header + " — Complete";
  if (!books.length) return warnings.length ? header : full + " (none apply)";
  const sections = books.map(({ name, body }) => ({
    name, body, section: `#### ${name}\n${body}`, link: `Linked — read ${name}.md`,
  }));
  const size = sections.reduce((sum, { section }) => sum + section.length + 2, full.length);
  if (size <= PACK_LIMIT && sections.every(({ body }) => body.length <= PLAYBOOK_LIMIT)) {
    return [full, ...sections.map(({ section }) => section)].join("\n\n");
  }

  const notice = `${header}\n[clipped at ${PACK_LIMIT} characters; read ${PLAYBOOK_DIR}/ for the rest]`;
  const spare = PACK_LIMIT - notice.length - sections.reduce((sum, { link }) => sum + link.length + 2, 0);
  if (spare < 0) {
    const extra = override ? ` Include ${named} from the phase override.` : "";
    return `${notice}\nPartial — read files whose match fields each overlap CLAUDE.md values (case-insensitive).${extra}`;
  }
  return [notice, ...fitPlaybooks(sections, spare)].join("\n\n");
}

interface Section {
  name: string;
  body: string;
  section: string;
  link: string;
}

function fitPlaybooks(sections: Section[], spare: number): string[] {
  let cut = false;
  return sections.map(({ name, body, section, link }) => {
    if (cut) return link;
    const available = spare + link.length;
    if (body.length <= PLAYBOOK_LIMIT && section.length <= available) {
      spare = available - section.length;
      return section;
    }
    cut = true;
    const label = `Partial — read ${name}.md in full\n`;
    return available > label.length ? label + body.slice(0, Math.min(PLAYBOOK_LIMIT, available - label.length)) : link;
  });
}
