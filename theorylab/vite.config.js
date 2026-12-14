import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import solid from "vite-plugin-solid";
import { defineConfig } from "vite";
import { deskPages } from "./desk-pages.js";

const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));

function garageLicenses() {
  return {
    name: "garage-license-assets",
    async generateBundle() {
      const qxf = await readFile(
        new URL("../research/rig-viz/fixtures/LICENSE.txt", import.meta.url),
      );
      const three = await readFile(
        new URL("./node_modules/three/LICENSE", import.meta.url),
      );
      this.emitFile({
        type: "asset",
        fileName: "licenses/three-MIT.txt",
        source: three,
      });
      this.emitFile({
        type: "asset",
        fileName: "licenses/garage-QXF-Apache-2.0.txt",
        source: qxf,
      });
    },
  };
}

// The stage loads gobo images next to its own module, so the build puts them beside the bundle.
function garageGobos() {
  const gobos = new URL("../research/rig-viz/gobos/", import.meta.url);
  return {
    name: "garage-gobo-assets",
    async generateBundle() {
      for (const name of await readdir(gobos, { recursive: true })) {
        if (!/\.(svg|png)$/.test(name)) continue;
        this.emitFile({
          type: "asset",
          fileName: `assets/gobos/${name}`,
          source: await readFile(new URL(name, gobos)),
        });
      }
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [solid(), garageLicenses(), garageGobos(), deskPages()],
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        "concept-a": fileURLToPath(new URL("./desks/concept-a.html", import.meta.url)),
        "concept-b": fileURLToPath(new URL("./desks/concept-b.html", import.meta.url)),
        "round-2": fileURLToPath(new URL("./desks/round-2.html", import.meta.url)),
        "round-3": fileURLToPath(new URL("./desks/round-3.html", import.meta.url)),
      },
    },
  },
  resolve: {
    dedupe: ["three", "solid-js"],
  },
  server: {
    fs: {
      allow: [repositoryRoot],
    },
  },
});
