/**
 * Node module-resolution hooks so `node --test` can import Next.js route
 * modules directly (the app uses `@/` path aliases and extensionless
 * imports). Loaded via `--import ./test/hooks.mjs` in the test script.
 */
import { registerHooks } from "node:module";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    let s = specifier;
    if (s.startsWith("@/")) {
      s = path.join(src, s.slice(2));
      if (
        !s.endsWith(".ts") &&
        !s.endsWith(".tsx") &&
        !s.endsWith(".js") &&
        !s.endsWith(".mjs")
      ) {
        for (const ext of [".ts", ".tsx", ".js"]) {
          if (existsSync(s + ext)) {
            s += ext;
            break;
          }
        }
      }
    } else if (s === "next/server") {
      // ESM resolver needs the explicit extension under strict mode
      s = "next/server.js";
    }
    return nextResolve(s, context);
  },
});
