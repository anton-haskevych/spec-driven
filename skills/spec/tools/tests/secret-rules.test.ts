import { expect, test } from "bun:test";
import { isPictureOrFont, isPlainText, secretIn, secretName } from "../sessions/secret-rules";

// Put together here, so neither origin nor this very check takes the test for a leak.
const key = (...parts: string[]) => parts.join("");
const letters = (length: number) => "aB3dE5gH7jK9mN2pQ4sT6vW8xY1z".repeat(6).slice(0, length);
const jwt = (payload: object) => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify(payload)).toString("base64url"), letters(43)].join(".");

test.each([
  ["private key", key("-----BEGIN RSA PRIV", "ATE KEY-----\n", letters(64), "\n", letters(64))],
  ["private key in JSON", key('"private_key": "-----BEGIN PRIV', "ATE KEY-----\\n", letters(64), '\\n"')],
  ["AWS", key("id = AK", "IA", "Q3EGRZ7LMNOPWXYZ")],
  ["AWS secret", key("aws_secret_access_", "key = ", letters(40))],
  ["GitHub", key("gh", "p_", letters(36))],
  ["GitHub, fine-grained", key("github", "_pat_", letters(22), "_", letters(59))],
  ["Anthropic", key("sk-", "ant-api03-", letters(93))],
  ["OpenAI", key("sk-", "proj-", letters(74))],
  ["Stripe", key("sk", "_live_", letters(24))],
  ["Stripe webhook", key("whs", "ec_", letters(32))],
  ["Slack", key("xo", "xb-123456789012-", letters(24))],
  ["Google", key("AI", "za", letters(35))],
  ["npm", key("np", "m_", letters(36))],
  ["npmrc", key("//registry.npmjs.org/:_auth", "Token=", letters(36))],
  ["SendGrid", key("S", "G.", letters(22), ".", letters(43))],
  ["Supabase", jwt({ role: "service_role" })],
  ["a password in an address", "DATABASE_URL=postgres://app:h7Gk2mQ9@db.crm.dance:5432/prod"],
  ["a password in an address without a name", "redis://:h7Gk$2m@Q9@cache.crm.dance:6379"],
  ["AWS secret, as code writes it", key("secretAccess", 'Key: "', letters(40), '"')],
  ["Slack app", key("xa", "pp-1-", letters(30))],
  ["Linear", key("lin_", "api_", letters(40))],
  ["DigitalOcean", key("dop", "_v1_", "0123456789abcdef".repeat(4))],
  ["age", key("AGE-SECRET-", "KEY-1", letters(58).toUpperCase())],
  ["kubeconfig", key("client-key-", "data: ", letters(60))],
])("%s is found", (_, text) => {
  expect(secretIn(`const a = 1;\n${text}\n`)).toBeDefined();
});

test.each([
  ["a header alone", key("-----BEGIN RSA PRIV", "ATE KEY-----")],
  ["the example of the AWS docs", key("AK", "IAIOSFODNN7EXAMPLE")],
  ["a session's token", jwt({ role: "authenticated" })],
  ["an address on this computer", "postgres://postgres:postgres@localhost:5432/dev and redis://u:pass@redis:6379"],
  ["an address in a manual", "https://username:password@github.com/acme/app.git and postgres://app:$PASSWORD@db.crm.dance"],
  ["a placeholder", "https://user:${PASSWORD}@api.crm.dance and _authToken=${NPM_TOKEN}"],
  ["words about secrets", "const secret = process.env.STRIPE_SECRET_KEY; // password: ask Taras"],
])("%s is left alone", (_, text) => {
  expect(secretIn(text)).toBeUndefined();
});

test("a file is told by its name, templates and public halves are not", () => {
  const secret = [".env", "web/.env.local", "prod.env", ".envrc", ".dev.vars", "certs/server.key", "a.pem", "push.p8", "old/id_ed25519", ".netrc", ".aws/credentials", "gcp/credentials.json", "terraform.tfstate.backup", "prod.tfvars",
    ".env~", ".env-prod", ".env_prod", "prod.env.bak", ".pgpass", "id_rsa.bak", "id_rsa copy 2", "config/.ENV", "server.key.old", ".kube/config", "infra/secrets.yml"];
  const plain = [".env.example", ".env.sample", "web/.env.template", "id_ed25519.pub", "server.key.example", "src/secrets.ts", "V12__keys.sql", "environment.ts", "keys/index.ts", "key.test.ts", "id_rsa.pub.bak", "config", "copy.ts"];
  expect(secret.filter((path) => !secretName(path, true))).toEqual([]);
  expect(plain.filter((path) => secretName(path, false))).toEqual([]);
  // Some projects keep these in Git, and then somebody decided it.
  const shared = [".env.test", ".env.development", "server.key.test", "config.env.test"];
  expect([shared.filter((path) => !secretName(path, false)), shared.filter((path) => secretName(path, true))]).toEqual([[], []]);
});

// As a process hands it over: what is no UTF-8 is a replacement character.
const out = (...bytes: (number | string)[]) => Buffer.concat(bytes.map((each) => typeof each === "string" ? Buffer.from(each) : Buffer.from([each]))).toString();

test("nobody can find a key in what isn't plain text, and a picture is known by its first bytes", () => {
  expect(["ключ é\n", "\u001b[31mred\u001b[0m\r\n\f"].map(isPlainText)).toEqual([true, true]);
  expect([out(0xff, 0xfe, "A", 0, "K", 0), out(0x1f, 0x8b, 8, 0), "SQLite format 3\0"].map(isPlainText)).toEqual([false, false, false]);
  expect([out(0x89, "PNG\r\n", 0x1a, "\n", 0), out(0xff, 0xd8, 0xff, 0xe0, 0, 16, "JFIF", 0), out(0xff, 0xd8, 0xff, 0xe1, 0x2c, 0xfe, "Exif", 0), out("RIFF", 0x24, 0xfe, 1, 0, "WEBP"), "wOF2\0"].map(isPictureOrFont)).toEqual(Array(5).fill(true));
  expect([out(0xff, 0xfe, "A", 0), out(0x1f, 0x8b, 8, 0), "SQLite format 3\0", "PK\u0003\u0004"].map(isPictureOrFont)).toEqual(Array(4).fill(false));
});
