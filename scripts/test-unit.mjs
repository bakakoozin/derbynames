import { globSync } from "node:fs";
import { spawnSync } from "node:child_process";

const files = globSync("src/**/*.test.ts").sort();
if (files.length === 0) {
  console.error("Aucun fichier de tests unitaires trouvé.");
  process.exit(1);
}

for (const file of files) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", "--import", "tsx", file], {
    stdio: "inherit",
    env: { ...process.env, EMAIL_API_URL: "https://mail.example.test", EMAIL_API_KEY: "unit-test", MAILPIT_URL: "" },
  });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exitCode = 1;
}
