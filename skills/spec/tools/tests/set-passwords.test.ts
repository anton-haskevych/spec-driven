import { expect, test } from "bun:test";
import { setsPassword } from "../sessions/set-passwords";

const YML = "config/application-prod.yml", TS = "src/client.ts";

test.each([
  [YML, "    password: abc"],
  [YML, "spring.datasource.password: 12345678  # the new one"],
  [YML, "password: my dog has fleas"],
  [YML, "    password: ${DB_PASSWORD:abc}"],
  ["config/application.properties", "app.jwt-secret=h7Gk2"],
  ["wp-config.php", "define( 'DB_PASSWORD', 'abc' );"],
  ["wp-config.php", "define('SECURE_AUTH_KEY',  'h7:Gk2mQ9');"],
  [".npmrc", "//registry.npmjs.org/:_password=YWJj"],
  [".npmrc", "_auth=YWJjOmRlZg=="],
  [".npmrc", "//npm.crm.dance/:_authToken=abc"],
  ["settings.xml", "<server><password>abc</password></server>"],
  ["beans.xml", '<property name="password" value="abc"/>'],
  ["deploy.sh", "export DB_PASSWORD=hunter2"],
  ["deploy.sh", "mysql --user=root --password=hunter2 crm"],
  ["deploy.sh", "PGPASSWORD='abc' psql"],
  ["compose.yml", "SMTP_PASS: abc"],
  ["Dockerfile", "ENV DB_PASSWORD hunter2"],
  ["package.json", '  "clientSecret": "abc",'],
  [TS, 'const dbPassword = "abc";'],
  [TS, 'const password: string = "abc";'],
  [TS, 'const url = "jdbc:mysql://db/crm?user=app&password=abc";'],
  ["config.php", "'password' => 'abc',"],
  ["main.tf", 'password = "abc"'],
  ["notes.md", "password: hunter2"],
  ["k8s/deployment.yml", "- name: DB_PASSWORD_PROD\n  value: abc"],
  ["task.json", '{ "name": "API_KEY", "value": "abc" }'],
])("%s: %s", (path, text) => {
  expect(setsPassword(path, `first: line\n${text}\nlast: line`)).toBeDefined();
});

test.each([
  [YML, "password: ${DB_PASSWORD}"],
  [YML, "password: ${DB_PASSWORD:}"],
  [YML, "password: '{{ vault_password }}'"],
  [YML, "password: vault:secret/data/db#password"],
  [YML, "password_file: /run/secrets/db"],
  [YML, "password: /run/secrets/db"],
  [YML, "password: changeme"],
  [YML, "password: # ask Taras"],
  [YML, "password:\n  type: string"],
  [".env.example", "API_TOKEN=<your-token>"],
  [".npmrc", "//registry.npmjs.org/:_authToken=${NPM_TOKEN}"],
  [".github/workflows/ci.yml", "token: ${{ secrets.NPM_TOKEN }}\npermissions:\n  id-token: write"],
  ["package.json", '"jsonwebtoken": "^9.0.2", "maxTokens": 4096, "token": 12'],
  ["src/locales/de.json", '"password": "Passwort"'],
  ["en.json", '"password": "Password", "newPassword": "Password"'],
  ["main.tf", "password = var.db_password"],
  [TS, "password: string;\ntoken = await next();\nsetPassword(value);"],
  [TS, 'if (field === "password" && token !== "abc") return;'],
  [TS, 'const PASSWORD_FIELD = "abc", tokenUrl = "abc", passwordHash = "abc";'],
  [TS, 'password: "must have eight letters"'],
  [TS, 'expect(["pass", "fail"]).toContain(token, "running"); const x = { pass: "passed" }; sample.pass = "unavailable";'],
  [TS, 'sameAs("password", "repeatPassword");'],
  [TS, "const secret = `${prefix}`;"],
  ["notes.md", "password: `src/login.ts:12`\nToken: ask Taras for it\n| token | abc |"],
  ["k8s/deployment.yml", "- name: DB_PASSWORD\n  valueFrom:\n    secretKeyRef: db"],
])("%s lets pass: %s", (path, text) => {
  expect(setsPassword(path, text)).toBeUndefined();
});

test("a changed value is known by the name beside it, and one that was there before is no news", () => {
  const whole = "- name: DB_PASSWORD\n  value: abc\n- name: PORT\n  value: 80\n";
  expect(setsPassword(YML, "  value: abc", () => whole)).toBe("a password");
  expect(setsPassword(YML, "  value: 80", () => whole)).toBeUndefined();
});

test("a line of megabytes is read in no time", () => {
  const started = performance.now();
  for (const piece of ["a-", "a", " ", "name: ", '("a', "<a>", 'a:"b",value:1,']) setsPassword("bundle.json", piece.repeat(1_000_000 / piece.length) + "value");
  expect(performance.now() - started).toBeLessThan(5_000);
});
