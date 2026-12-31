# Development Guide: Lightroom Preset Importer

This document covers the architecture, testing, and extension patterns for the Lightroom Preset Importer extension.

## Quick Start

```bash
npm install
npm run build      # Build the extension
npm test          # Run tests
npm run dev       # Watch mode for development
```

Output: `dist/index.js` (the ESM bundle Safelight loads)

## Architecture Overview

The extension is structured in three layers:

### 1. **Parsers** (`src/parsers/`)

Convert raw file formats into a unified `LightroomPreset` structure.

- **xmp-parser.ts**: Parse XML Camera Raw settings using DOMParser
  - Input: `.xmp` File
  - Output: `{ name, settings }`
  - Extracts `crs:*` attributes from rdf:Description elements

- **lrtemplate-parser.ts**: Scan the Lua table without running it
  - Input: `.lrtemplate` File
  - Output: `{ name, settings }`
  - Matches braces and skips quoted strings to find the `settings` table, then reads its direct entries (strings, numbers, booleans, point-curve lists)
  - No full Lua interpreter needed

### 2. **Mappers** (`src/mappers/`)

Convert `LightroomPreset.settings` into Safelight's `DevelopParams`.

- **mapping-table.ts**: Declarative definition of 25+ parameter mappings
  - Each mapping: Lightroom key(s) → Safelight field + transformation
  - Transformations handle range conversion, clamping, scale
  - Special cases documented inline

- **param-mapper.ts**: Core conversion logic
  - Iterate through mappings, apply transformations
  - Handle special structures: HSL, vignette, grain
  - Return `{ name, params }`

### Capture One styles (`src/captureone/`)

- **style-parser.ts**: Reads the `<E K="…" V="…"/>` entries. `parseEntryFile` and `entriesIn` are also used by the Catalogue Import extension for session settings (`.cos`), as is `mapSettings`: keep them free of the preset importer
- **mapping.ts**: `RULES` says which control a setting belongs to and when it is in use. A setting is mapped only where its unit is known (stops, curve points); anything else is left out by name
- **importer.ts**: Returns the preset and tells what it came in without

### 3. **Entry Point** (`src/index.ts`)

Register with Safelight's extension API.

- Implements `activate(api)` exported as default
- Calls `api.registerPresetImporter({...})`
- Routes file to correct parser based on extension
- Pipes parsed preset through mapper

## File Format Internals

### XMP Format

Adobe Camera Raw settings stored as XML attributes in the `crs:` namespace:

```xml
<rdf:Description rdf:about="Preset Name"
  xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
  crs:Exposure="0.5"
  crs:Saturation="-20"
/>
```

**Parser strategy**: Use DOM querySelectorAll to find Description elements, iterate attributes, extract `crs:*` keys.

**Why not SAX?**: File sizes are small (< 10 KB typically), so DOM is fine. No streaming needed.

### LRTemplate Format

Lua table syntax (subset actually used by Lightroom):

```lua
s = {
  id = "uuid",
  internalName = "Preset Name",
  title = "Preset Name",
  type = "Develop",
  value = {
    settings = {
      Exposure2012 = 0.5,
      Contrast2012 = 12,
      Saturation = -20,
    },
    uuid = "uuid",
  },
  version = 0,
}
```

**Parser strategy**: a brace-matching scanner (no full Lua parser). It finds the `settings` table (or the outermost table when there is none), reads that table's direct `key = value` entries, pairs each point curve's flat `x, y, x, y, …` list, and leaves out other nested tables, such as a profile's own parameters.

**Why not Lua.js or another parser?**
- Lightroom only uses a tiny subset (assignments, strings, numbers, booleans, ignore tables)
- A small scanner is far smaller and covers the subset Lightroom writes
- If a preset uses exotic Lua syntax, it silently fails (graceful degradation)

## Parameter Mapping Reference

### Scales: values pass through

Lightroom writes each slider as it reads in its own UI, and Safelight's sliders use the same scales. A mapping therefore never rescales; it only clamps to Safelight's range (see `within()` in `mapping-table.ts`):

| Lightroom key | Safelight field | Range |
|---|---|---|
| `Exposure2012` (or 2010 `Exposure`) | exposure | −5 to +5 EV |
| `Contrast2012`, `Highlights2012`, `Shadows2012`, `Whites2012`, `Blacks2012` | contrast … blacks | ±100 |
| `Texture`, `Clarity2012` (or 2010 `Clarity`), `Dehaze`, `Vibrance`, `Saturation` | texture … saturation | ±100 |
| `Temperature`, `Tint` | temperature, tint | 2000–50000 K, ±150 |
| `Sharpness`, `SharpenRadius`, `SharpenDetail`, `SharpenEdgeMasking` | sharpening … sharpenMasking | amount 0–150, radius 1–3, detail and masking 0–100 |
| `LuminanceSmoothing`, `LuminanceNoiseReductionDetail`, `LuminanceNoiseReductionContrast` | luminanceNR … | 0–100 |
| `ColorNoiseReduction`, `ColorNoiseReductionDetail`, `ColorNoiseReductionSmoothness` | colorNR … | 0–100 |

Pitfalls the tests pin:

- **Process 2010 tone keys** — `Contrast` (0–100, default 25) and `Shadows` (black clipping) are not the 2012 sliders under an old name, so only the `*2012` keys are read for contrast, highlights, shadows, whites and blacks.
- **White balance** — `Temperature`/`Tint` are taken only when `WhiteBalance` is absent or `Custom`. As Shot and Auto values are one photo's own white balance (a sidecar carries them). A `Temperature` below 2000 isn't Kelvin and is ignored rather than clamped.

### Structured mappings (`param-mapper.ts`)

- **HSL** — `HueAdjustment*`, `SaturationAdjustment*`, `LuminanceAdjustment*` → `hsl.hue/saturation/luminance`, ±100. `GrayMixer*` is the black-and-white mix, not HSL luminance.
- **Tone curves** — `ToneCurvePV2012` and its `Red`/`Green`/`Blue` variants. The XMP parser turns each `rdf:Seq` of `"x, y"` points into `[x, y]` pairs on 0–255; the mapper rescales them to 0–1. Missing channels become the identity curve.
- **Colour grading** — shadow and highlight hue/saturation are still written under `SplitToning*` names; `ColorGrade*` wins when both exist. Midtone, global and every luminance come from `ColorGrade*`. Blending/Balance have no counterpart, so the shadow/highlight ranges keep their defaults.
- **Vignette** — the post-crop vignette (`PostCropVignetteAmount/Midpoint/Roundness/Feather/HighlightContrast`). Plain `Vignette*` keys are lens vignetting correction.
- **Grain** — `GrainAmount`, `GrainSize` (Safelight's minimum is 25), `GrainFrequency` → roughness.
- **Black & white** — `ConvertToGrayscale` → saturation −100 (no B&W mode in Safelight).

### Only the preset's own settings

A preset embeds its camera profile under `crs:Look`, with its own nested `rdf:Description` (including a tone curve and `ProcessVersion`). The XMP parser reads only the `rdf:Description` elements directly under `rdf:RDF`, so profile internals never become adjustments.

### Unsupported Parameters

Camera profiles, lens profiles and lens vignetting, automatic CA, the B&W mix weights, colour grading Blending/Balance, JPEG-relative white balance (`IncrementalTemperature`/`IncrementalTint`), masks, crop and transform. They are silently skipped.

## Adding New Parameter Mappings

### 1. Identify the Lightroom Key

Find it in a sample .xmp or .lrtemplate file. For example: `Temperature`, `Clarity`, `GrainAmount`.

### 2. Identify the Safelight Target

Check `DevelopParams` in `src/safelight.d.ts` (copied from Safelight's `extension-types/safelight.d.ts`) for the exact field name and type.

### 3. Check the Scales Match

Confirm the Lightroom value and the Safelight field use the same scale (they almost always do). The transform then only clamps to Safelight's range with `within(min, max)`.

### 4. Add to Mapping Table

Edit `src/mappers/mapping-table.ts`:

```typescript
{ lrKeys: ["MyLRParam", "MyLRParamAlternate"], safelightKey: "myParamField", transform: within(-100, 100) },
```

`lrKeys` are tried in order; the first one present wins.

### 5. Test

```bash
npm test
```

Write a test case in `src/mappers/param-mapper.test.ts`:

```typescript
it("maps MyLRParam correctly", async () => {
  const preset: LightroomPreset = {
    name: "Test",
    settings: { MyLRParam: 50 },
  };
  const result = await mapLightroomToDevelopParams(preset);
  expect(result?.params.myParamField).toBe(expectedValue);
});
```

## Testing Strategy

### Unit Tests (Vitest)

- **Parser tests**: Parse fixture files, verify structure extraction
- **Mapper tests**: Map known preset objects, verify output ranges
- **Utility tests**: Clamp, scale, numeric parsing edge cases

Run:
```bash
npm test
```

### Integration Tests (Manual)

1. Create a test preset in Lightroom: `.xmp` + `.lrtemplate` files
2. Import via PresetsPanel UI
3. Apply to a photo in Develop module
4. Visually compare: Lightroom original vs. Safelight imported

### Regression Testing

Keep sample Lightroom preset files in `test/fixtures/`:
- `simple.xmp` — basic tone adjustments
- `hsl-mixer.lrtemplate` — 8-band HSL test
- `vignette-grain.xmp` — post-processing effects
- `complex.lrtemplate` — comprehensive multi-param preset

Run fixtures through parser + mapper on each build to catch regressions.

## Common Issues & Fixes

### Issue: "Preset imports but adjustments are off"

**Cause**: Safelight's rendering pipeline differs from Lightroom's. Tone curves, colour spaces, defaults are different.

**Fix**: Document as expected behaviour in README. Some users may need to tweak imported presets manually.

### Issue: "Some parameters aren't mapping"

**Cause**: Missing entry in mapping-table.ts or Lightroom key name mismatch.

**Fix**: 
1. Look up the exact LR key name in the source preset file (the importer logs nothing)
2. Add a new mapping entry, with a test

## Build & Deployment

### Build for Distribution

```bash
npm run build
```

Creates `dist/index.js` — a single ESM file ready for Safelight.

> **Important:** `dist/index.js` must be **committed** to the repo. Safelight's
> "Install from GitHub" flow downloads the repo source tarball and looks for the
> entry bundle named in `safelight.json` (`main: "dist/index.js"`). If `dist/` is
> git-ignored, installs fail with `Entry bundle "dist/index.js" not found in repo`.
> Always run `npm run build` and commit the result before pushing a release.

### Install from GitHub (Extensions store)

In Safelight, install by `owner/repo` (optionally `owner/repo#branch`). Safelight
fetches the tarball for that ref and copies the committed files — including
`dist/index.js` — into the plugins directory. No build runs on install, so the
bundle has to already be in the repo.

### For manual / local installation

Copy the entire extension folder (with a built `dist/`) to Safelight's plugins directory:

**macOS**: `~/Library/Application Support/Safelight/plugins/`  
**Windows**: `C:\Users\<user>\AppData\Roaming\Safelight\plugins\`  
**Linux**: `~/.config/Safelight/plugins/`

Then restart Safelight or reload extensions.

### Version Bump

1. Update `safelight.json`: `version` field
2. Update `package.json`: `version` field
3. Update `README.md`: **Version** footer
4. `npm run build` and commit `dist/index.js`
5. Commit & tag: `git tag v1.0.1`, then push (`git push && git push --tags`)

## Extending the Importer

### Adding Support for Another Format

Example: Add DNG sidecar XMP support.

1. Create `src/parsers/dng-xmp-parser.ts`
2. Implement `parseDngXmpPreset(file: File): Promise<LightroomPreset | null>`
3. Register in `src/index.ts`:

```typescript
api.registerPresetImporter({
  id: "dng-xmp-importer",
  label: "DNG sidecar XMP",
  extensions: [".xmp"],  // or a new extension
  parse: async (file) => {
    if (isDngSidecar(file)) {
      const preset = await parseDngXmpPreset(file);
      return preset ? await mapLightroomToDevelopParams(preset) : null;
    }
    return null;
  },
});
```

### Adding Support for Another App

Example: Adobe Lightroom CC (cloud) presets.

1. Research LR CC's preset format
2. Create `src/parsers/lr-cc-parser.ts`
3. Implement parser + mapping adjustments
4. Register as a separate importer with its own id/label

This keeps concerns separate and lets each importer fail independently.

## Performance Considerations

- **File size**: Expect .xmp and .lrtemplate files to be < 10 KB
- **Parse time**: Scanning is instant (< 10 ms)
- **Map time**: Transformation is O(n) in number of mappings, typically < 5 ms
- **Total**: End-to-end import should take < 50 ms (not noticeable to user)

No optimization needed for typical use cases.

## Security

- **No network requests** — Files are parsed locally
- **No eval()** — the Lua table is scanned as text, never run
- **No file write** — Importer is read-only (Safelight manages saves)
- **File.text()** — Uses browser Blob API, safe for UTF-8 text

No security concerns for this use case.

## Debugging

### Enable Console Logging

In `src/index.ts`:

```typescript
parse: async (file: File) => {
  console.log("[LR import] Parsing:", file.name);
  const lower = file.name.toLowerCase();

  if (lower.endsWith(".xmp")) {
    const lrPreset = await parseXmpPreset(file);
    console.log("[LR import] Parsed XMP:", lrPreset);
    ...
  }
}
```

Then open the console with the Developer Tools extension installed (Safelight has no DevTools shortcut of its own on Windows) and watch it during import. Remove the logging before release.

### Inspect Parsed Settings

In the browser console after importing a preset:

```javascript
// In PresetsPanel or develop module
window.safelight?.stores?.usePresetsStore?.getState()?.presets
  .slice(-1)[0]  // Last imported preset
```

You can see the exact `params` that were imported.

## Contributing Guidelines

1. **Add tests** for any new mapper or parser
2. **Document edge cases** in comments
3. **Update README** if changing user-visible behaviour
4. **Follow TypeScript strict mode** (strict: true in tsconfig)
5. **Use meaningful names** — `mapExposure` not `m1`
6. **Comment why, not what** — the code shows what, comments explain why

## Related Issues

- Safelight #21: Camera profiles & lens correction
- Safelight #XX: Colour grading wheels UI (would enable better split-toning mapping)

---

**Last updated**: 2024  
**Maintainer**: Anthony
