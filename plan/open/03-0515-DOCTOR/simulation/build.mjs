// Makes index.html from src: one file, no request. Run: node build.mjs
import { readFileSync, writeFileSync } from "node:fs";

const src = new URL("./src/", import.meta.url);
const read = (name) => readFileSync(new URL(name, src), "utf8");
const font = (name) => `data:font/woff;base64,${readFileSync(new URL(name, src)).toString("base64")}`;
const js = ["rules.js", "room.js", "page.js"].map(read).join("\n").replace(/^import .*;\n/gm, "").replace(/^export /gm, "");
const css = read("page.css").replace("/*ARCHIVO*/", () => font("Archivo-wdth-wght.woff")).replace("/*SHOULDERS*/", () => font("BigShouldersDisplay-wght.woff"));
const page = read("page.html").replace("/*CSS*/", () => css).replace("/*CHECKS*/", () => read("checks.txt")).replace("/*JS*/", () => js);
writeFileSync(new URL("./index.html", import.meta.url), page);
