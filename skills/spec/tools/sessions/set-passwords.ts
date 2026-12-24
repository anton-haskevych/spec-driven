// Whether text sets a password, token or secret, also when its value has no known format. This guesses, so it is asked only
// about edits that nobody committed: one that is held for nothing costs a copy, and a password that left costs more.

const CODE = /\.(?:[cm]?[jt]sx?|java|kts?|py|rb|go|rs|php|swift|[ch]|cc|cpp|hpp|cs|scala|sql|s?css|less|html?|vue|svelte|astro|graphql|proto|gradle|groovy|dart|ex|exs|lua|tf|hcl)$/i;
const PROSE = /\.(?:mdx?|txt|rst|adoc)$/i;
const TRANSLATIONS = /(?:^|\/)(?:i18n|locales?|lang|languages|translations?)\//i;

type Kind = "a password" | "a token or secret";

// Which environment it is for says nothing about what it is.
const WHERE = /^(?:prod|production|live|staging|stage|dev|local)$/;
// `firstPass: "failed"` is about something else, and code has many of those.
const WHOSE_PASS = /^(?:db|database|mysql|redis|smtp|mail|email|ftp|user|root|admin)$/;
const KEYS = /^(?:api|access|secret|private|encryption|signing|auth|account|master)$/;

function kindOf(name: string, isCode: boolean): Kind | undefined {
  if (/^_auth$/i.test(name)) return "a password";
  const words = name.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  while (words.length > 1 && WHERE.test(words.at(-1)!)) words.pop();
  const [last = "", before = ""] = words.toReversed();
  if (/(?:password|passwd|passphrase)$/.test(last) || last === "pwd" || (last === "pass" && (!isCode || WHOSE_PASS.test(before)))) return "a password";
  const isKey = (last === "key" && KEYS.test(before)) || (last.endsWith("key") && KEYS.test(last.slice(0, -3)));
  return isKey || last === "secret" || last === "token" ? "a token or secret" : undefined;
}

// Each part has a bound, because a generated file can be one line of megabytes.
const NAME = String.raw`(?<![\w.-])(?<name>[\w.-]{1,80})`;
const QUOTED = String.raw`(?<quote>["'${"`"}])(?<quoted>(?:(?!\k<quote>)[^\\\n]|\\.){1,200})\k<quote>`;
// Without taking it, because the next one can be on the same line: `--user=root --password=abc`.
const TO_THE_END = String.raw`(?=(?<rest>[^\s"'${"`"}][^\n]{0,200}))`;
const SETS = String.raw`["'\]]{0,2}[ \t]{0,20}(?::[ \t]{0,9}[\w<>[\]|?.]{1,40}[ \t]{0,9}=(?![=>])|:=|=>|[?+]?=(?![=~>])|:(?!:))[ \t]{0,20}`;

const ASSIGNED = new RegExp(`${NAME}${SETS}(?:${QUOTED}|${TO_THE_END})`, "g");
// define('DB_PASSWORD', 'abc')
const PASSED = new RegExp(String.raw`\w\([ \t]{0,9}["']${NAME}["'][ \t]{0,9},[ \t]{0,9}${QUOTED}[ \t]{0,9}\)`, "g");
const TAG = /<(?<name>[\w.:-]{1,80})>(?<rest>[^<>\n]{1,200})<\/\k<name>>/g;
const IN_ADDRESS = /(?<=[?&])(?<!&&)(?<name>[\w.-]{1,80})=(?<rest>[^&\s"'`<>;]{1,200})/g;
const DOCKER = /^[ \t]{0,20}(?:ENV|ARG)[ \t]{1,9}(?<name>\w{1,80})[ \t]{1,9}(?<rest>[^\s=][^\n]{0,200})/gm;
// Its name stands beside it: `name: DB_PASSWORD`, then `value: abc`.
const PAIR = new RegExp(String.raw`\b(?:name|key)["']?[ \t]{0,9}[:=][ \t]{0,9}["']?${NAME}["']?[ \t]{0,9},?\s{1,80}(?<value>["']?value["']?[ \t]{0,9}[:=][ \t]{0,9}(?:${QUOTED}|(?<rest>[^\s"'][^\n]{0,200})))`, "gi");

// `added`: the lines that are new. `whole`: the file they are in.
export function setsPassword(path: string, added: string, whole: () => string = () => added): Kind | undefined {
  if (TRANSLATIONS.test(path)) return undefined;
  const isCode = CODE.test(path), isProse = PROSE.test(path);
  const holds = ({ groups = {} }: RegExpExecArray, isLiteral = false): Kind | undefined => {
    const { name = "", quote, quoted, rest = "" } = groups, kind = kindOf(name, isCode);
    if (!kind) return undefined;
    // In Markdown it marks code, and what is in it is usually a place in it.
    if (quote === "`" && !isCode) return undefined;
    if (quoted === undefined && isCode && !isLiteral) return undefined;
    const value = quoted ?? withoutComment(rest);
    // The name of another field, as in `sameAs("password", "repeatPassword")`.
    if (isCode && /^[a-z]+(?:[A-Z][a-z]+)+$/.test(value) && kindOf(value, isCode)) return undefined;
    // In code and prose several words are a message about it.
    if (/\s/.test(value) && (isCode || isProse || kind !== "a password")) return undefined;
    return isReal(value, name, kind) ? kind : undefined;
  };
  const first = (pattern: RegExp, text: string, isLiteral?: boolean) => {
    for (const match of text.matchAll(pattern)) {
      const kind = holds(match, isLiteral);
      if (kind) return kind;
    }
    return undefined;
  };
  const inAddress = first(IN_ADDRESS, added, true);
  return first(ASSIGNED, added) ?? first(PASSED, added) ?? first(TAG, added, true) ?? (inAddress === "a password" ? inAddress : undefined)
    ?? (/dockerfile/i.test(path) ? first(DOCKER, added) : undefined) ?? (/value/i.test(added) ? pairIn(whole(), added, holds) : undefined);
}

function pairIn(whole: string, added: string, holds: (match: RegExpExecArray) => Kind | undefined): Kind | undefined {
  for (const match of whole.matchAll(PAIR)) {
    const kind = added.includes(match.groups?.value ?? "") ? holds(match) : undefined;
    if (kind) return kind;
  }
  return undefined;
}

const withoutComment = (rest: string): string => rest.replace(/(?:^|[ \t]+)(?:#|;|\/\/).*$/, "").replace(/[\s,;}]+$/, "");

const REFERENCE = /^(?:[$%@<!*&{[(]|#\{|ENC[[(]|(?:vault|op|arn|env|ssm|file|https?|secretsmanager):|(?:~|\.{1,2})?\/[\w.-]+\/|(?:process\.env|secrets|var|env)\.)/i;
const DEFAULT = /^\$\{\w[\w.-]*:[-=]?(?<value>[^{}]*)\}$/;
const NOTHING = /^(?:|pass|null|nil|none|undefined|true|false|yes|no|on|off|read|write|required|optional|string|str|text|hidden|redacted|removed|empty|todo|tbd|test|example|sample|dummy|fake|mock|unused|inherit|change[-_ ]?(?:me|it|this)|replace[-_ ]?(?:me|this)|your[-_ ].*|.*[-_ ]here|my[-_](?:password|secret|token|key)|x+|\*+|\.+|…|-+)$/i;

export const isRealPassword = (value: string, name: string): boolean => isReal(value, name, "a password");

const plain = (text: string) => text.toLowerCase().replace(/[^a-z]/g, "");

function isReal(value: string, name: string, kind: Kind): boolean {
  const standsIn = DEFAULT.exec(value)?.groups?.value;
  // `${DB_PASSWORD:abc}` has a password in it as well.
  if (standsIn !== undefined) return !standsIn.startsWith("?") && isReal(standsIn, name, kind);
  if (REFERENCE.test(value) || NOTHING.test(value)) return false;
  if (kind !== "a password" && /^[\d_.]+$/.test(value)) return false;
  const said = plain(value);
  return said === "" || (!plain(name).endsWith(said) && !/^(?:password|passwd|pwd|secret|token|apikey)$/.test(said));
}
