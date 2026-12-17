import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

export function resolve(specifier, context, nextResolve) {
  if (!specifier.startsWith("@/")) return nextResolve(specifier, context);
  const base = new URL(specifier.slice(2), root);
  const target = [".ts", ".tsx", ".js", ".mjs", ".json"]
    .map((extension) => new URL(`${base.href}${extension}`))
    .find((candidate) => existsSync(fileURLToPath(candidate))) ?? base;
  return nextResolve(target.href, context);
}

export function load(url, context, nextLoad) {
  if (url.endsWith(".json")) {
    return { format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")};`, shortCircuit: true };
  }
  return nextLoad(url, context);
}
