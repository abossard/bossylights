// The suite builds the shell and the engine one time, before the workers start (`globalSetup` of `playwright.config.ts`).
// A worker starts these programs and does not build them: macOS refuses a program that one build copies while a worker starts it.
import { cargoBuild } from "../scripts/cargo-build.mjs";

/** Builds the shell and the engine, and puts where cargo put them into the environment. The workers read it from there. */
export default function build() {
  process.env.E2E_PROGRAMS = JSON.stringify(cargoBuild(["-q", "-p", "shell", "-p", "engine-server"]));
}

/** Where cargo put each program: { name: path }. */
export const programs = (): Record<string, string> => JSON.parse(process.env.E2E_PROGRAMS!);
