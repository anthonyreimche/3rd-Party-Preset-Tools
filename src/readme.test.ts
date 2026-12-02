import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { MAPPING_TABLE } from "./mappers/mapping-table";
import { parseLrTemplatePreset } from "./parsers/lrtemplate-parser";
import { parseXmpPreset } from "./parsers/xmp-parser";
import { mapLightroomToDevelopParams } from "./mappers/param-mapper";

const readme = readFileSync(resolve(__dirname, "..", "README.md"), "utf8");

function section(heading: string): string {
  const start = readme.indexOf(heading);
  expect(start, `README has a "${heading}" heading`).toBeGreaterThanOrEqual(0);
  const next = readme.indexOf("\n#", start + heading.length);
  return readme.slice(start, next < 0 ? undefined : next);
}

function lrtemplateExample(): string {
  const block = /```lua\r?\n([\s\S]*?)```/.exec(section("### `.lrtemplate`"));
  expect(block, "the .lrtemplate section holds a lua example").not.toBeNull();
  return block![1];
}

// The example elides further settings with a "..." line; a reader copying it
// drops that line, so the test does too.
function xmpExample(): string {
  const block = /```xml\r?\n([\s\S]*?)```/.exec(section("### `.xmp`"));
  expect(block, "the .xmp section holds an xml example").not.toBeNull();
  return block![1].replace(/^\s*\.\.\.\s*$\r?\n/m, "");
}

describe("README", () => {
  it("shows an .xmp example that imports as the settings it lists", async () => {
    const preset = await parseXmpPreset(new File([xmpExample()], "example.xmp"));
    expect(preset).not.toBeNull();
    const mapped = await mapLightroomToDevelopParams(preset!);
    expect(mapped?.params).toEqual({ exposure: 0.5, saturation: -20 });
  });

  it("shows the .lrtemplate example in the nesting the format really has", () => {
    expect(lrtemplateExample()).toMatch(/\bvalue\s*=\s*\{[\s\S]*\bsettings\s*=\s*\{/);
  });

  it("only lists .lrtemplate example settings the importer reads", async () => {
    const example = lrtemplateExample();
    const preset = await parseLrTemplatePreset(new File([example], "example.lrtemplate"));
    expect(preset).not.toBeNull();

    const read = new Set(MAPPING_TABLE.flatMap((m) => m.lrKeys));
    const ignored = Object.keys(preset!.settings).filter((key) => !read.has(key));
    expect(ignored).toEqual([]);

    const mapped = await mapLightroomToDevelopParams(preset!);
    expect(Object.keys(mapped!.params)).toHaveLength(Object.keys(preset!.settings).length);
  });

  it("lists every key the importer reads in the Supported Settings table", () => {
    const table = section("## Supported Settings");
    const wildcards = [...table.matchAll(/`(\w+)\*`/g)].map((m) => m[1]);
    const missing = MAPPING_TABLE.flatMap((m) => m.lrKeys).filter(
      (key) => !table.includes(`\`${key}\``) && !wildcards.some((prefix) => key.startsWith(prefix)),
    );
    expect(missing).toEqual([]);
  });

  // The Presets extension docks its panel in Develop's left column by default.
  it("sends readers to the side of Develop where the Presets panel docks", () => {
    const usage = section("### Importing Presets");
    expect(usage).toMatch(/\*\*Presets panel\*\* \(left side/);
    expect(usage).not.toMatch(/right sidebar/i);
  });

  it("describes the .lrtemplate reader as it works, not as regex extraction", () => {
    expect(readme.match(/.*regex.*/gi) ?? []).toEqual([]);
  });
});
