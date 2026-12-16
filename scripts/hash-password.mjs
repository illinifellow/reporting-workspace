/**
 * Prints the argon2id hash of a password read from standard input, for the
 * `AUTH_PASSWORD_HASH_<ROLE>` variables. The password is never echoed, logged or stored.
 *
 * Usage: `yarn hash-password`, type the password, press Enter (or pipe it in).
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
console.log(
  await hash(password, {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  }),
);
