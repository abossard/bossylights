import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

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

export default defineConfig({
  base: "./",
  plugins: [react(), garageLicenses()],
  server: {
    fs: {
      allow: [repositoryRoot],
    },
  },
});
