import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";

const manifest = JSON.parse(readFileSync(resolve(__dirname, "..", "safelight.json"), "utf8")) as {
  repository?: string;
  categories?: string[];
};

describe("safelight.json", () => {
  // The Extensions window finds the README and matches the store's card to
  // the installed copy through the repository.
  it("names its repository", () => {
    expect(manifest.repository).toBe("anthonyreimche/3rd-Party-Preset-Tools");
  });

  it("uses the store's category slug", () => {
    expect(manifest.categories).toEqual(["preset"]);
  });
});
