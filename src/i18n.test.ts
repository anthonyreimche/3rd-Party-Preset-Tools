// The importer in the interface's language (Safelight 3.2.11, #326). Safelight
// translates its name and those it registers for the Presets panel's Import
// menu from the locale files; what a style came in without is translated here.
// Every locale file translates exactly those keys.

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { CONTROLS } from "./captureone/mapping";
import { activate } from "./index";

type Importer = Parameters<Parameters<typeof activate>[0]["registerPresetImporter"]>[0];

const LOCALES = resolve(__dirname, "..", "locales");
const manifest = JSON.parse(readFileSync(resolve(__dirname, "..", "safelight.json"), "utf8")) as {
  name: string;
  minAppVersion: string;
  languages: { available: string[] };
};
const locale = (code: string): Record<string, string> =>
  JSON.parse(readFileSync(resolve(LOCALES, `${code}.json`), "utf8"));
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const importerSource = readFileSync(resolve(__dirname, "captureone", "importer.ts"), "utf8");

/** Every key it shows: its name, the importers' labels, and the notices' words. */
function shownKeys(): string[] {
  const importers: Importer[] = [];
  activate({ registerPresetImporter: (c: Importer) => importers.push(c) } as unknown as Parameters<typeof activate>[0]);
  const messages = [...importerSource.matchAll(/i18n\.t\("([^"]+)"/g)].map((m) => m[1]);
  return [manifest.name, ...importers.map((i) => i.label), ...Object.values(CONTROLS), ...messages].sort();
}

describe("the importer in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
    expect([...manifest.languages.available].sort()).toEqual(files);
    expect(manifest.minAppVersion).toBe("3.2.11");
  });

  it("translates every key it registers, in every language, keeping the formats' names", () => {
    const keys = shownKeys();
    for (const code of manifest.languages.available) {
      const table = locale(code);
      expect(keys.filter((k) => !(k in table)), `${code} is missing`).toEqual([]);
      expect(Object.keys(table).filter((k) => !keys.includes(k)), `${code} has unused`).toEqual([]);
      for (const k of keys) expect(placeholders(table[k]), `${code} ${k}`).toEqual(placeholders(k));
      for (const k of keys) for (const format of ["Lightroom", "Capture One"]) expect(table[k].includes(format), `${code} ${k}`).toBe(k.includes(format));
      expect(table["Lightroom preset (.xmp, .lrtemplate)"]).toContain(".xmp, .lrtemplate");
    }
  });
});
