/**
 * Shared helpers for the regression records ("goldens").
 *
 * A golden is a recording of what the game does today. The tests replay the
 * same seeded inputs and fail if anything comes out differently, so a refactor
 * cannot change behaviour unnoticed. When behaviour is changed on purpose, run
 * `npm run golden:update` and commit the regenerated files with the change.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const UPDATING = process.env.UPDATE_GOLDEN === "1";
/** Set REGRESSION_DUMP to a directory to write full transcripts for diffing two versions. */
export const DUMP_DIR = process.env.REGRESSION_DUMP ? resolve(process.env.REGRESSION_DUMP) : undefined;

/** JSON with object keys sorted, so property order in the code does not matter. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

export const digest = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12);

export function readGolden<T>(path: string): T | undefined {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : undefined;
}

export function writeGolden(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 1) + "\n");
}

export function dump(name: string, text: string): void {
  if (!DUMP_DIR) return;
  const file = resolve(DUMP_DIR, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

export const HOW_TO_UPDATE =
  "If this change in behaviour is intended, run `npm run golden:update` and commit the result. " +
  "To see what changed, run with REGRESSION_DUMP=<dir> on both versions and diff the two directories.";
