// Builds the web script from one source, src/index.ts:
//   dist/osonai-web.js  for a script tag: window.Osonai.mount (the Osonai server serves it at /web.js)
//   dist/index.js       for npm: import { mount } from "@osonai/web"
// `npm run build` then writes dist/index.d.ts with tsc.
import { build } from "esbuild";
import { join } from "node:path";
import pkg from "./package.json" with { type: "json" };

const here = import.meta.dirname;
const common = {
  entryPoints: [join(here, "src/index.ts")],
  bundle: true,
  platform: "browser",
  target: ["es2020", "safari15"],
  define: { SDK: JSON.stringify(`web/${pkg.version}`) },
  logLevel: "warning",
};
await build({ ...common, outfile: join(here, "dist/osonai-web.js"), format: "iife", globalName: "Osonai", minify: true });
await build({ ...common, outfile: join(here, "dist/index.js"), format: "esm" });
console.log("wrote dist/osonai-web.js and dist/index.js");
