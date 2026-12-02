import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it, expect } from "vitest";

const root = resolve(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const developerDocs = ["DEVELOPMENT.md", "IMPLEMENTATION_SUMMARY.md"];

// The project tree in IMPLEMENTATION_SUMMARY.md, as repo-relative paths.
function summaryTree(): string[] {
  const summary = read("IMPLEMENTATION_SUMMARY.md");
  const block = /## Project Structure\s*```\r?\n([\s\S]*?)```/.exec(summary);
  expect(block, "IMPLEMENTATION_SUMMARY.md has a project tree").not.toBeNull();

  const parents: string[] = [];
  const paths: string[] = [];
  for (const line of block![1].split(/\r?\n/)) {
    const entry = /^([│\s]*)[├└]── (\S+)/.exec(line);
    if (!entry) continue;
    const depth = entry[1].length / 4;
    const name = entry[2].replace(/\/$/, "");
    parents.length = depth;
    paths.push([...parents, name].join("/"));
    parents.push(name);
  }
  return paths;
}

function sourceFiles(dir = "src"): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "__fixtures__" ? [] : sourceFiles(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

describe("developer docs", () => {
  it.each(developerDocs)("%s spells the app Safelight", (file) => {
    expect(read(file).match(/.*SafeLight.*/g) ?? []).toEqual([]);
  });

  it("lists only files that exist in the project tree", () => {
    const missing = summaryTree().filter((path) => !existsSync(join(root, path)));
    expect(missing).toEqual([]);
  });

  it("lists every source file in the project tree", () => {
    const listed = new Set(summaryTree());
    expect(sourceFiles().filter((path) => !listed.has(path))).toEqual([]);
  });

  it("points at the extension's own type declarations, not core's", () => {
    for (const file of developerDocs) {
      expect(read(file)).not.toMatch(/src\/catalog\/types\.ts|(?<![\w-])types\.ts\b/);
    }
  });

  it.each(developerDocs)("%s describes the .lrtemplate reader as it works, not as regex extraction", (file) => {
    expect(read(file).match(/.*regex.*/gi) ?? []).toEqual([]);
  });
});
