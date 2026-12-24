import { expect, test } from "bun:test";
import { secretIn, secretName } from "../sessions/secret-rules";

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
])("%s is found", (_, text) => {
  expect(secretIn(`const a = 1;\n${text}\n`)).toBeDefined();
});

test.each([
  ["a header alone", key("-----BEGIN RSA PRIV", "ATE KEY-----")],
  ["the example of the AWS docs", key("AK", "IAIOSFODNN7EXAMPLE")],
  ["a session's token", jwt({ role: "authenticated" })],
  ["an address on this computer", "postgres://postgres:postgres@localhost:5432/dev and redis://u:pass@redis:6379"],
  ["a placeholder", "https://user:${PASSWORD}@api.crm.dance and _authToken=${NPM_TOKEN}"],
  ["words about secrets", "const secret = process.env.STRIPE_SECRET_KEY; // password: ask Taras"],
])("%s is left alone", (_, text) => {
  expect(secretIn(text)).toBeUndefined();
});

test("a file is told by its name, templates and public halves are not", () => {
  const secret = [".env", "web/.env.local", "prod.env", ".envrc", ".dev.vars", "certs/server.key", "a.pem", "push.p8", "old/id_ed25519", ".netrc", ".aws/credentials", "gcp/credentials.json", "terraform.tfstate.backup", "prod.tfvars"];
  const plain = [".env.example", ".env.sample", "web/.env.template", "id_ed25519.pub", "src/secrets.ts", "V12__keys.sql", "environment.ts", "keys/index.ts"];
  expect(secret.filter((path) => !secretName(path))).toEqual([]);
  expect(plain.filter(secretName)).toEqual([]);
});
