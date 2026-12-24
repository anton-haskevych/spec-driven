import { expect, test } from "bun:test";
import { guessedIn } from "../sessions/unsaved-secrets";

// Put together here, so nobody takes the test for a leak.
const key = (...parts: string[]) => parts.join("");
const letters = "aB3dE5gH7jK9mN2pQ4sT6vW8xY1z";

test.each([
  ["dump.sql", "INSERT INTO users VALUES ('a','Tr0ub4dor');"],
  ["db/prod-dump.sql.1", "x"],
  ["backup_2026-12-23.sql", "x"],
  ["studio.sql", "-- PostgreSQL database dump\n--\nCOPY public.users (email, name) FROM stdin;\na@b.c\tA"],
  ["studio.sql", "-- MySQL dump 10.13\nINSERT INTO `users` VALUES (1,'a');"],
  ["seed.sql", "insert into app.users (email, password, name)\n  values ('a@b.c', 'Tr0ub4dor', 'A');"],
  ["roles.sql", "CREATE USER app WITH LOGIN PASSWORD 'Tr0ub4dor';"],
  ["roles.sql", "CREATE USER 'app'@'%' IDENTIFIED BY 'Tr0ub4dor';"],
  ["www/wp-config.php", "password: Tr0ub4dor"],
  ["run.sh", "curl -u admin:Tr0ub4dor https://x.crm.dance"],
  ["notes.md", "`curl -s --user 'admin:Tr0ub4dor' https://x.crm.dance`"],
  ["run.sh", "curl https://x.crm.dance \\\n  -X POST -su \"$USER:Tr0ub4dor\""],
  ["api.http", key("Authorization: Bea", "rer ", letters)],
  ["run.sh", key("curl -H 'authorization: bea", "rer ", "c".repeat(60), "'")],
  ["src/pay.ts", key("const k = 'sk", "_test_", letters, "';")],
  ["src/pay.ts", key("const k = 'rk", "_test_", letters, "';")],
  ["a.yml", "password: Tr0ub4dor"],
])("%s: %s", (path, text) => {
  expect(guessedIn(path, `first line\n${text}\nlast line`)).toBeDefined();
});

test.each([
  ["db/migration/V12__drop_backup_tables.sql", "DROP TABLE users_backup;"],
  ["db/structure.sql", "-- PostgreSQL database dump\nCREATE TABLE users (password text NOT NULL);"],
  ["seed.sql", "INSERT INTO studios (name, city) VALUES ('Nadia', 'Lviv');"],
  ["seed.sql", "INSERT INTO users (email, password) SELECT email, crypt(:pw, gen_salt('bf')) FROM staff;"],
  ["roles.sql", "ALTER USER app WITH PASSWORD :'password';"],
  ["wp-config-sample.php", "define( 'DB_PASSWORD', 'password_here' );"],
  ["run.sh", "curl -u \"$USER:$PASS\" https://x.crm.dance && curl -u admin:admin localhost:3000 && curl -u user:pass https://x.crm.dance"],
  ["run.sh", "curl -o out:put https://x.crm.dance; docker run -u 1000:1000 web"],
  ["src/api.ts", "headers: { Authorization: `Bearer ${token}`, other: 'Bearer ' + token }"],
  ["README.md", "Authorization: Bearer YOUR_SUPABASE_SERVICE_KEY, or Bearer <the-token>, or Bearer your-access-token-goes-here"],
  ["src/pay.test.ts", "const k = 'sk_test_123';"],
])("%s lets pass: %s", (path, text) => {
  expect(guessedIn(path, text)).toBeUndefined();
});

test("a line of megabytes is read in no time", () => {
  const started = performance.now();
  for (const piece of ["curl ", "curl -u a", "insert into a (", "insert into a (b) values (", "Bearer ", "password '"]) guessedIn("bundle.sql", piece.repeat(1_000_000 / piece.length));
  expect(performance.now() - started).toBeLessThan(5_000);
});
