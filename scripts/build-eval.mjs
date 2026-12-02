// Bundles evals/wayly-nyc-eval.src.ts (+ lib/ code and the catalog) into evals/wayly-nyc-eval.mjs.
//
//   npm run eval:build
//   node scripts/build-eval.mjs [--catalog=path/to/catalog.json] [--outfile=path]
//
// --catalog swaps the bundled data/nyc-poi-v1.json for another copy (e.g. a patched fixture), for testing.
// The "@/" path alias resolves through tsconfig.json paths.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const catalog = args.find((arg) => arg.startsWith("--catalog="))?.slice(10);
const outfile = path.resolve(root, args.find((arg) => arg.startsWith("--outfile="))?.slice(10) ?? "evals/wayly-nyc-eval.mjs");

const catalogOverride = catalog && {
  name: "catalog-override",
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /data\/nyc-poi-v1\.json$/ }, () => ({ path: path.resolve(catalog) }));
  },
};

await build({
  absWorkingDir: root,
  entryPoints: ["evals/wayly-nyc-eval.src.ts"],
  outfile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  tsconfig: "tsconfig.json",
  // CommonJS dependencies (openai, …) call require(); give the ESM bundle one.
  banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
  logLevel: "warning",
  plugins: catalogOverride ? [catalogOverride] : [],
});
console.log(`Built ${path.relative(root, outfile)}${catalog ? ` with catalog ${catalog}` : ""}`);
