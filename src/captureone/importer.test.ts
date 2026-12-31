import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { importStyle } from "./importer";

type Notice = { message: string; tone: string };

const notices: Notice[] = [];
const host = {
  i18n: { t: (key: string, values: Record<string, string | number> = {}) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name])) },
  ui: {
    notify: (notice: Notice) => {
      notices.push(notice);
      return { update: () => {}, close: () => {} };
    },
  },
} as unknown as Parameters<typeof importStyle>[0];

const file = (name: string, entries: string) => new File([`<?xml version="1.0"?><SL Engine="1300">${entries}</SL>`], name);

beforeEach(() => {
  notices.length = 0;
});

describe("importing a style", () => {
  it("brings its exposure and curves across, and names what stays behind", async () => {
    const fixture = new File([readFileSync(resolve(__dirname, "..", "__fixtures__", "evening-film.costyle"))], "evening-film.costyle");
    const result = await importStyle(host, fixture);
    expect(result?.name).toBe("Evening & Film");
    expect(result?.params).toEqual({
      exposure: 0.35,
      toneCurve: {
        rgb: [{ x: 0, y: 0.05 }, { x: 0.25, y: 0.2 }, { x: 0.75, y: 0.8 }, { x: 1, y: 0.97 }],
        red: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        green: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        blue: [{ x: 0, y: 0.1 }, { x: 1, y: 0.9 }],
      },
    });
    expect(notices).toEqual([
      { tone: "warning", message: "“Evening & Film” came in without: Contrast 3.2, Shadows 12, Colour balance, Vignette, Film grain 20. Safelight has no exact match for these." },
    ]);
  });

  it("says nothing when everything came across", async () => {
    await importStyle(host, file("a.costyle", '<E K="Exposure" V="1"/>'));
    expect(notices).toEqual([]);
  });

  it("counts settings it doesn't know among what stays behind", async () => {
    await importStyle(host, file("a.costyle", '<E K="Exposure" V="1"/><E K="FancyNewTool" V="5"/>'));
    expect(notices[0].message).toContain("without: FancyNewTool.");
  });

  it("stops at a style nothing of which has a match, saying what it holds", async () => {
    await expect(importStyle(host, file("a.costyle", '<E K="Contrast" V="5"/>'))).rejects.toThrow(
      "Safelight has no exact match for anything in this style: Contrast 5.",
    );
    expect(notices).toEqual([]);
  });

  it.each([
    ["a style with everything at its start", file("a.costyle", '<E K="Contrast" V="0"/>')],
    ["a file that isn't a style", new File(["hello"], "a.costyle")],
  ])("finds no settings in %s", async (_what, given) => {
    expect(await importStyle(host, given)).toBeNull();
  });

  it("names layers as left out", async () => {
    const layered = new File(['<?xml version="1.0"?><SL><E K="Exposure" V="1"/></SL><LDS><LD><LA><E K="Contrast" V="9"/></LA></LD></LDS>'], "a.costyle");
    await importStyle(host, layered);
    expect(notices[0].message).toContain("without: Layers 1.");
  });
});
