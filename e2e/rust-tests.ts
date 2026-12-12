import { readdirSync } from "node:fs";
import { join } from "node:path";

/** Each Rust file under `dir`. A `target` folder has no source. */
export const rustFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "target" ? [] : rustFiles(path);
    return entry.name.endsWith(".rs") ? [path] : [];
  });
