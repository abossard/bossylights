import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

// In a mutation run (`npm run test:mutants:ui`) each run of the tests has one active mutant in this variable. The mutated code reads it from
// `process.env`, which the page does not have, so the page gets it here.
const mutant = process.env.__STRYKER_ACTIVE_MUTANT__;
const activeMutant = {
  name: "active-mutant",
  transformIndexHtml: () =>
    mutant === undefined ? [] : [{ tag: "script", children: `globalThis.__stryker__ = { activeMutant: ${JSON.stringify(mutant)} };`, injectTo: "head-prepend" as const }],
};

export default defineConfig({
  base: "./",
  plugins: [solid(), activeMutant],
  build: { rollupOptions: { input: "desk.html" } },
  // A browser test keeps the page that it opened, also when a file changes while it runs.
  server: { host: "127.0.0.1", port: 5174, strictPort: true, ...(process.env.E2E_PROGRAMS === undefined ? {} : { hmr: false }) },
});
