/**
 * Prints the argon2id hash of a password read from standard input, for the
 * `AUTH_PASSWORD_HASH_<ROLE>` variables. The password is never echoed, logged or stored.
 *
 * The hash is printed twice: as is (for a hosting dashboard), and as a `.env`-ready value with
 * every `$` written `\$`, because Next expands `$NAME` inside `.env` values and would otherwise
 * cut the hash at its first `$`.
 *
 * Usage: `yarn hash-password [role]`, type the password, press Enter (or pipe it in). With a role
 * (`radiologist`, `admin`, `tester`) the `.env` line names its variable, ready to paste.
 */
import { hash } from "@node-rs/argon2";
import { createInterface } from "node:readline";

const readPassword = () =>
  new Promise((resolve) => {
    const input = createInterface({ input: process.stdin, terminal: false });
    if (process.stdin.isTTY) process.stderr.write("Password: ");
    input.once("line", (line) => {
      input.close();
      resolve(line);
    });
  });

const password = await readPassword();
if (!password) {
  console.error("No password given.");
  process.exit(1);
}
// Argon2id with OWASP-recommended parameters: 19 MiB memory, 2 iterations, 1 lane.
const passwordHash = await hash(password, {
  algorithm: 2,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
});

/**
 * Escapes a value for a `.env` file read by Next, which expands `$NAME` references.
 *
 * @param {string} value - Raw value.
 * @returns {string} The value with every `$` written `\$`.
 */
const escapeForDotenv = (value) => value.replaceAll("$", "\\$");

console.log(`Hash (dashboards, environment variables): ${passwordHash}`);
const role = process.argv[2];
console.log(
  role
    ? `AUTH_PASSWORD_HASH_${role.toUpperCase()}=${escapeForDotenv(passwordHash)}`
    : `For .env: ${escapeForDotenv(passwordHash)}`,
);
