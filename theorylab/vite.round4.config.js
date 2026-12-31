import { fileURLToPath } from "node:url";
import solid from "vite-plugin-solid";
import { defineConfig } from "vite";
export default defineConfig({ base: "./", plugins: [solid()], root: fileURLToPath(new URL("./desks", import.meta.url)), build: { outDir: fileURLToPath(new URL("./dist-round4", import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 4000, rollupOptions: { input: ["round-4", "round-4-empty", "auto-dj"].map((page) => fileURLToPath(new URL(`./desks/${page}.html`, import.meta.url))) } } });
