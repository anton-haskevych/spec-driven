import { isRealPassword, setsPassword } from "./set-passwords";

// What an edit that nobody committed is held for, beside the formats that are known for sure (secret-rules.ts). Like
// set-passwords.ts this guesses.

type Guess = "a copy of a database" | "a Stripe key" | "a password" | "a token or secret";

const DUMP_NAME = /(?:^|\/)(?:(?:dump|backup)s?(?![a-z])[^/]*|[^/]*[._ -](?:dump|backup)s?)\.sql(?:\.\w+)?$/i;
// One of the tables alone, without rows, is part of many projects.
const DUMP_HEAD = /^-- (?:PostgreSQL database|MySQL|MariaDB) dump/m, ROWS = /^(?:COPY [^\n]{1,2000} FROM stdin;|INSERT INTO )/m;
const PASSWORDS_FILE = /(?:^|\/)wp-config(?![._-]sample)[^/]*\.php$/i;

const STRIPE_TEST = /\b[sr]k_test_[A-Za-z0-9]{20}/;
const BEARER = /\bBearer[ \t]{1,4}(?<token>[\w.~+/-]{20,2000})/gi;
// `YOUR_ACCESS_TOKEN`, `your-access-token-goes-here`
const IN_WORDS = /^(?:[A-Z]+(?:[_-][A-Z]+)+|[a-z]+(?:[_-][a-z]+)+)$/;
// A backslash goes on in the next line.
const CURL = /\bcurl\b(?:[^\n]|(?<=\\)\n){0,1000}?\s(?:-[a-z]{0,9}u|--(?:proxy-)?user|-U)[ \t=]{0,4}["']?(?<user>[^\s:"']{0,100}):(?<password>[^\s"'`\\]{1,200})/gi;

const SQL = /\.sql$/i;
const SQL_PASSWORD = /\b(?:PASSWORD|IDENTIFIED\s{1,9}BY)\s{1,9}'(?<password>[^'\n]{1,200})'/gi;
const INSERT = /\bINSERT\s{1,9}INTO\s{1,9}[^\s(]{1,200}\s{0,9}\((?<columns>[^()]{1,2000})\)\s{0,9}VALUES\s{0,9}\([^)]{0,2000}?'/gi;
const PASSWORD_COLUMN = /(?:^|,)[\s"`[]{0,9}(?:\w{0,40}_)?(?:password|passwd|pwd)[\s"`\]]{0,9}(?:,|$)/i;

const all = (pattern: RegExp, text: string) => [...text.matchAll(pattern)].map(({ groups = {} }) => groups);
const isPassword = (value: string) => isRealPassword(value, "password");

// `added`: the lines that are new. `whole`: the file they are in.
export function guessedIn(path: string, added: string, whole?: () => string): Guess | undefined {
  if (DUMP_NAME.test(path) || (DUMP_HEAD.test(added) && ROWS.test(added))) return "a copy of a database";
  if (PASSWORDS_FILE.test(path)) return "a password";
  if (STRIPE_TEST.test(added)) return "a Stripe key";
  if (all(BEARER, added).some(({ token = "" }) => !IN_WORDS.test(token))) return "a token or secret";
  if (all(CURL, added).some(({ user, password = "" }) => password !== user && isPassword(password))) return "a password";
  if (SQL.test(path) && (all(SQL_PASSWORD, added).some(({ password = "" }) => isPassword(password)) || all(INSERT, added).some(({ columns = "" }) => PASSWORD_COLUMN.test(columns)))) return "a password";
  return setsPassword(path, added, whole);
}
