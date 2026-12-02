// Resolves the app's "@/..." path alias, extensionless TS imports and JSON imports for node --test.
import { register } from "node:module";
register(new URL("./alias-hooks.mjs", import.meta.url));
