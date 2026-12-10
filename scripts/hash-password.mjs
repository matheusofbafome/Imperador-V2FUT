// Item 6 — Gera o hash scrypt da senha humana inicial do modo hospedado.
// Uso: node scripts/hash-password.mjs   (digite a senha duas vezes; nada é exibido)
//      ou envie a senha pela entrada padrão (uma linha). O resultado vai para V1_HOSTED_INITIAL_PASSWORD_HASH
//      somente na primeira inicialização e deve ser removido do ambiente depois. A senha nunca é registrada.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const api = fileURLToPath(new URL("../artifacts/api-server/", import.meta.url));
const requireApi = createRequire(
  new URL("../artifacts/api-server/package.json", import.meta.url),
);
const { build } = requireApi("esbuild");
// Import the current password implementation, without opening a store or starting the server.
const compiled = await build({
  stdin: {
    contents:
      "export { hashPassword, passwordProblem } from './src/v1/hosted-auth.ts';",
    resolveDir: api,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { hashPassword, passwordProblem } = await import(
  "data:text/javascript;base64," +
    Buffer.from(compiled.outputFiles[0].contents).toString("base64")
);

function readHidden(prompt) {
  return new Promise((done) => {
    process.stderr.write(prompt);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (char) => {
      if (char === "\r" || char === "\n") {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off("data", onData);
        process.stderr.write("\n");
        done(value);
      } else if (char === "\u0003") process.exit(130);
      else if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
      else value += char;
    };
    stdin.on("data", onData);
  });
}

async function readPiped() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text.replace(/\r?\n$/, "");
}

const password = process.stdin.isTTY
  ? await readHidden("Senha: ")
  : await readPiped();
if (
  process.stdin.isTTY &&
  (await readHidden("Repita a senha: ")) !== password
) {
  console.error("As senhas não conferem.");
  process.exit(1);
}
const problem = passwordProblem(password);
if (problem) {
  console.error(problem);
  process.exit(1);
}
process.stdout.write(`${await hashPassword(password)}\n`);
