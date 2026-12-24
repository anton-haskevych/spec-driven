// What must not leave this computer by itself. Nobody looked at an unsaved edit yet, and the repository can be public.
// The formats are those of gitleaks, without the ones that guess.

const NAMES = [
  /^\.env(?:\..+)?$|\.env$|^\.envrc$|^\.dev\.vars$/,
  /\.(?:pem|key|p8|p12|pfx|jks|keystore|tfvars)$|\.tfstate(?:\..+)?$/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)$|^\.(?:netrc|git-credentials|pypirc|htpasswd)$|^credentials\.json$/,
];
const TEMPLATE = /\.(?:example|sample|template|dist|defaults)$/;

export function secretName(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return !TEMPLATE.test(name) && (NAMES.some((pattern) => pattern.test(name)) || /(?:^|\/)\.aws\/credentials$/.test(path));
}

const FORMATS: readonly [kind: string, pattern: RegExp][] = [
  ["a private key", /-----BEGIN[ A-Z0-9_-]{0,60}PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,300}?[A-Za-z0-9+/]{40}/],
  ["an AWS key", /\b(?:AKIA|ASIA|ABIA|ACCA)(?!\w{9}EXAMPLE)[A-Z2-7]{16}\b/],
  ["an AWS key", /aws_?secret_?access_?key["']?\s*[=:]\s*["']?[A-Za-z0-9/+]{40}\b/i],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36}|\bgithub_pat_\w{60}/],
  ["a GitLab token", /\bglpat-[\w-]{20}/],
  ["an Anthropic key", /\bsk-ant-[a-z0-9]+-[\w-]{60}/],
  ["an OpenAI key", /\bsk-(?:proj|svcacct|admin)-[\w-]{40}|\bsk-[A-Za-z0-9]{20}T3BlbkFJ/],
  ["a Stripe key", /\b[sr]k_live_[A-Za-z0-9]{20}|\bwhsec_[A-Za-z0-9+/=]{32}/],
  ["a Slack token", /\bxox[abeoprs]-[\w-]{20}|hooks\.slack\.com\/services\/T\w+\/B\w+\/\w{20}/],
  ["a Google key", /\bAIza[\w-]{35}|\bGOCSPX-[\w-]{28}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}|_authToken=(?!\$)\S{20}/],
  ["a SendGrid key", /\bSG\.[\w-]{22}\.[\w-]{43}/],
  ["a Supabase key", /\bsb_secret_[\w-]{20}/],
];

const TOKEN = /\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]{20}/g;
const ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'`<>${}]+:([^\s/@"'`<>${}]{3,})@([^\s/:"'`?]+)/gi;
const NOWHERE = /^(?:127\.|0\.0\.0\.0|10\.|192\.168\.)|(?:^|\.)(?:example\.(?:com|org|net)|local|localhost|internal|test|invalid)$/i;

// The kind of the first one. Never the text itself, because what is said about it is written down.
export function secretIn(text: string): string | undefined {
  const found = FORMATS.find(([, pattern]) => pattern.test(text));
  if (found) return found[0];
  if ([...text.matchAll(TOKEN)].some(([, payload = ""]) => Buffer.from(payload, "base64url").toString().includes("service_role"))) return "a Supabase key";
  const isReal = (host: string) => host.includes(".") && !NOWHERE.test(host);
  return [...text.matchAll(ADDRESS)].some(([, , host = ""]) => isReal(host)) ? "a password in an address" : undefined;
}
