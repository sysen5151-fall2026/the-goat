import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
function pick(p) {
  for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
    const f = p + ext;
    if (existsSync(f) && statSync(f).isFile()) return f;
  }
  return null;
}
export async function resolve(spec, ctx, next) {
  const [bare, query] = spec.split("?");
  let file = null;
  if (bare.startsWith("@/")) file = pick(ROOT + bare.slice(2));
  else if ((bare.startsWith("./") || bare.startsWith("../")) && ctx.parentURL?.startsWith(pathToFileURL(ROOT).href))
    file = pick(fileURLToPath(new URL(bare, ctx.parentURL)));
  if (file) return next(pathToFileURL(file).href + (query ? `?${query}` : ""), ctx);
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  if (url.split("?")[0].endsWith(".json"))
    return { format: "module", source: `export default ${readFileSync(fileURLToPath(url.split("?")[0]), "utf8")};`, shortCircuit: true };
  return next(url, ctx);
}
