import { run } from "../../../packages/security-cli/src/cli.js";

run(process.argv.slice(2)).then((code) => {
  process.exit(code ?? 1);
});
