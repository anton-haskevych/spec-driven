import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";

export function matchesMessage(content: unknown, input: unknown) {
  if (!Array.isArray(content) || content.length !== 2 || !isRecord(content[0])) return false;
  const { textElements, text_elements, ...text } = content[0];
  return [textElements, text_elements].every(v => v === undefined || isDeepStrictEqual(v, []))
    && isDeepStrictEqual([text, content[1]], input);
}
