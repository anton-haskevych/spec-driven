// What must not leave this computer by itself. Nobody looked at an unsaved edit yet, and the repository can be public.
// The formats are those of gitleaks, without the ones that guess.

const NAMES = [
  /^\.env(?:[._-].+)?$|\.env$|^\.envrc$|^\.dev\.vars$/i,
  /\.(?:pem|key|ppk|p8|p12|pfx|jks|keystore|tfvars(?:\.json)?)$|\.tfstate(?:\..+)?$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$|^[._]netrc$|^\.(?:pgpass|my\.cnf|mylogin\.cnf|git-credentials|pypirc|htpasswd|s3cfg|boto|dockercfg|vault-token)$/i,
  /^kubeconfig$|^credentials(?:\.(?:json|csv|ya?ml|ini))?$|^(?:client_)?secrets?\.(?:json|ya?ml|toml)$/i,
];
const PLACES = /(?:^|\/)\.(?:kube\/config|docker\/config\.json)$/i;
// These are made for Git, so only what is in them counts.
const TEMPLATE = /[._-](?:example|sample|template|dist|defaults)$/i;
// So are some of these, but only their commit says so.
const STAGE = /[._-](?:test|testing|development|dev|staging|production|prod)$/i;
// What editors, people and the Finder call another copy of the same file.
const ANOTHER_COPY = /(?:~|[._ -](?:bak|backup|old|orig|saved?|copy|tmp|\d+))+$/i;

export function secretName(path: string, isCommitted: boolean): boolean {
  const original = path.replace(ANOTHER_COPY, ""), name = original.slice(original.lastIndexOf("/") + 1);
  if (TEMPLATE.test(name) || (isCommitted && /[._-](?:test|development)$/i.test(name))) return false;
  return [name, ...isCommitted ? [] : [name.replace(STAGE, "")]].some((each) => NAMES.some((pattern) => pattern.test(each))) || PLACES.test(original);
}

const PRIVATE_KEY = /-----BEGIN[ A-Z0-9_-]{0,60}PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,300}?[A-Za-z0-9+/]{40}/;

const FORMATS: readonly [kind: string, pattern: RegExp][] = [
  ["a private key", PRIVATE_KEY],
  ["a private key", /client-key-data["']?:\s*["']?[A-Za-z0-9+/=]{40}|\bAGE-SECRET-KEY-1[0-9A-Z]{58}/],
  ["an AWS key", /\b(?:AKIA|ASIA|ABIA|ACCA)(?!\w{9}EXAMPLE)[A-Z2-7]{16}\b/],
  ["an AWS key", /secret_?access_?key["']?\s*[=:]\s*["']?[A-Za-z0-9/+]{40}\b/i],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36}|\bgithub_pat_\w{60}/],
  ["a GitLab token", /\bglpat-[\w-]{20}/],
  ["an Anthropic key", /\bsk-ant-[a-z0-9]+-[\w-]{60}/],
  ["an OpenAI key", /\bsk-(?:proj|svcacct|admin)-[\w-]{40}|\bsk-[A-Za-z0-9]{20}T3BlbkFJ/],
  ["an OpenRouter key", /\bsk-or-v1-[0-9a-f]{64}/],
  ["a Hugging Face token", /\bhf_[A-Za-z0-9]{34}/],
  ["a Stripe key", /\b[sr]k_live_[A-Za-z0-9]{20}|\bwhsec_[A-Za-z0-9+/=]{32}/],
  ["a Slack token", /\bxox[abeoprs]-[\w-]{20}|\bxapp-\d-[\w-]{20}|hooks\.slack\.com\/services\/T\w+\/B\w+\/\w{20}/],
  ["a Google key", /\bAIza[\w-]{35}|\bGOCSPX-[\w-]{28}|\b1\/\/0[\w-]{30}/],
  ["an Azure key", /AccountKey=[A-Za-z0-9+/]{86}==/],
  ["a DigitalOcean token", /\bdo[opr]_v1_[a-f0-9]{64}/],
  ["a Shopify token", /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}/],
  ["a Linear key", /\blin_api_[A-Za-z0-9]{40}/],
  ["a PostHog key", /\bphx_[A-Za-z0-9]{40}/],
  ["a Telegram token", /\b\d{8,10}:AA[\w-]{33}/],
  ["a PyPI token", /\bpypi-AgEIcHlwaS5vcmc[\w-]{50}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}|_authToken=(?!\$)\S{20}/],
  ["a SendGrid key", /\bSG\.[\w-]{22}\.[\w-]{43}/],
  ["a Supabase key", /\bsb_secret_[\w-]{20}/],
];

const TOKEN = /\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]{20}/g;
const ADDRESS = /\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@"'`<>${}]*:((?!\$)[^\s/"'`<>{}]{3,})@([^\s/:@"'`?]+)/gi;
const PLACEHOLDER = /^(?:pass(?:w(?:or)?d)?|pwd|secret|changeme|x+|\*+|\.+)$/i;
const NOWHERE = /^(?:127\.|0\.0\.0\.0|10\.|192\.168\.)|(?:^|\.)(?:example\.(?:com|org|net)|local|localhost|internal|test|invalid)$/i;

// The kind of the first one. Never the text itself, because what is said about it is written down.
export function secretIn(text: string): string | undefined {
  const found = FORMATS.find(([, pattern]) => pattern.test(text));
  if (found) return found[0];
  if ([...text.matchAll(TOKEN)].some(([, payload = ""]) => Buffer.from(payload, "base64url").toString().includes("service_role"))) return "a Supabase key";
  const isReal = (password: string, host: string) => !PLACEHOLDER.test(password) && host.includes(".") && !NOWHERE.test(host);
  return [...text.matchAll(ADDRESS)].some(([, password = "", host = ""]) => isReal(password, host)) ? "a password in an address" : undefined;
}

// A changed key keeps its first line, so the lines that were added don't show what they are.
const LONG_AS_A_KEY = /[A-Za-z0-9+/]{40}/;
export const isPrivateKey = (added: string, whole: () => string | undefined): boolean => LONG_AS_A_KEY.test(added) && PRIVATE_KEY.test(whole() ?? "");

// As it comes out of a process, where a byte that is no UTF-8 is U+FFFD. A key in anything else can't be found: it is
// compressed, or has a NUL between its letters.
export const isPlainText = (text: string): boolean => !/[\0\uFFFD]/.test(text);

// By the first bytes of a file, read the same way: PNG, JPEG, GIF, WebP, AVIF and WOFF. Then icons and TrueType.
const PICTURE = /^(?:\uFFFDPNG\r\n|\uFFFD{3,4}[\s\S]{0,3}(?:JFIF|Exif)|GIF8[79]a|RIFF[\s\S]{1,4}WEBP|[\s\S]{4}ftypavif|wOF[F2]|OTTO)/;
const OTHERS = ["\0\0\u0001\0", "\0\u0001\0\0\0"];
export const isPictureOrFont = (content: string): boolean => PICTURE.test(content) || OTHERS.some((start) => content.startsWith(start));
