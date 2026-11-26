import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

const child = spawn(process.execPath, ["node_modules/vinext/dist/cli.js", "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_WAYLY_DEV_RUN_ID: `${Date.now()}-${randomUUID()}` },
});

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => { process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1); });
