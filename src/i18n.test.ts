// The importer in the interface's language (Safelight 3.2.11, #326). Its only
// text is the name it registers for the Presets panel's Import menu and its
// own name, both in English; Safelight translates them under the same keys
// from the locale files. Every locale file translates exactly those keys.

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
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

/** Every key it shows: its name and the importer's label. */
function shownKeys(): string[] {
  const importers: Importer[] = [];
  activate({ registerPresetImporter: (c) => importers.push(c) });
  return [manifest.name, ...importers.map((i) => i.label)].sort();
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
      for (const k of keys) expect(table[k], `${code} ${k}`).toContain("Lightroom");
      expect(table["Lightroom preset (.xmp, .lrtemplate)"]).toContain(".xmp, .lrtemplate");
    }
  });
});
