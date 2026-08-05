#!/usr/bin/env node
/**
 * `npm run sample` — writes a sample session into ./samples so the app can
 * be explored without a pi installation:
 *
 *   npm run sample
 *   PI_SESSIONS_DIR=./samples npm run dev
 *
 * The file is generated from the same fixture the /demo page renders.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { demoSessionJsonl } from "../src/lib/sample.ts";

const dir = join(process.cwd(), "samples");
const projectDir = join(dir, "--demo-project--");
mkdirSync(projectDir, { recursive: true });
const file = join(projectDir, "2026-06-01T09-12-00Z_019fd0e9-demo.jsonl");
writeFileSync(file, demoSessionJsonl());

console.log(`Wrote a sample session to ${file}`);
console.log("Now run the app against it:");
console.log("  PI_SESSIONS_DIR=./samples npm run dev");
