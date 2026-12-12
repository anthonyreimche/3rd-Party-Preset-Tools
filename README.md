# Lightroom Preset Importer

This extension lets Safelight's Presets panel import presets in the Lightroom preset formats, .xmp and .lrtemplate, and maps their settings onto Safelight's develop settings.

## Features

- **Import `.xmp` presets** (XML settings files)
- **Import `.lrtemplate` presets** (the older Lua-table format)
- **Automatic parameter mapping** — 25+ core adjustments automatically converted
- **Partial presets** — Imported presets behave like Safelight partial presets: a single slider a preset leaves out keeps the photo's current value. Five settings come across as whole groups: the HSL mixer, the tone curve, colour grading, the post-crop vignette and grain. A preset that sets any part of one of these groups resets the rest of that group to neutral (vignette midpoint 50, roundness 0, feather 50, highlights 0; grain size 25, roughness 50). Grain colour is always 0, because the preset format has no grain colour
- **HSL mixer support** — Colour channel adjustments (Hue, Saturation, Luminance) from the preset's colour mixer
- **Vignette & grain** — Post-processing effects converted where possible
- **Graceful degradation** — Unsupported settings are silently skipped

## Installation

Install it from the open source extension library in Safelight's Extensions window. It activates automatically.

## Usage

### Importing Presets

1. Open the **Develop module**
2. Go to the **Presets panel** (left side of Develop, unless you've moved it)
3. Click the **Import** button
4. Choose a `.xmp` or `.lrtemplate` file

The preset is added to the list and applied to the current photo as one history step. Select it in the list later to apply it to another photo.

## Supported Settings

The following preset settings map to Safelight's develop settings:

| Setting | Preset key(s) | Safelight Field |
|---|---|---|
| Exposure | `Exposure2012`, or `Exposure` when the preset has no `Exposure2012` | exposure |
| Contrast, Highlights, Shadows, Whites, Blacks | `Contrast2012`, `Highlights2012`, `Shadows2012`, `Whites2012`, `Blacks2012` | contrast … blacks |
| Texture, Clarity, Dehaze | `Texture`, `Clarity2012` (or `Clarity`), `Dehaze` | texture, clarity, dehaze |
| Vibrance, Saturation | `Vibrance`, `Saturation` | vibrance, saturation |
| Temperature, Tint (custom white balance only) | `Temperature`, `Tint` | temperature, tint |
| Sharpening (amount, radius, detail, masking) | `Sharpness`, `SharpenRadius`, `SharpenDetail`, `SharpenEdgeMasking` | sharpening … sharpenMasking |
| Noise Reduction (luminance, detail, contrast; colour, detail, smoothness) | `LuminanceSmoothing`, `LuminanceNoiseReduction*`, `ColorNoiseReduction*` | luminanceNR …, colorNR … |
| HSL / Colour mixer (8 channels) | `HueAdjustment*`, `SaturationAdjustment*`, `LuminanceAdjustment*` | hsl |
| Tone curve (point curve, R, G, B) | `ToneCurvePV2012`, `ToneCurvePV2012Red/Green/Blue` | toneCurve |
| Colour grading (shadows, midtones, highlights, global) | `ColorGrade*`, `SplitToning*` | colorGrading |
| Post-crop vignette | `PostCropVignette*` | vignette |
| Grain | `GrainAmount`, `GrainSize`, `GrainFrequency` | grain |
| Black & White | `ConvertToGrayscale` | saturation −100 |

## Unsupported Settings

The following settings have no Safelight equivalent and are **silently skipped**:

- **Camera Profiles** — including the profile embedded in a preset (`crs:Look`)
- **Lens Profiles** and **lens vignetting correction** (`VignetteAmount`)
- **Automatic Lateral CA** — Automatic chromatic aberration correction
- **B&W mix** (`GrayMixer*`) — a black-and-white preset imports fully desaturated
- **Colour grading Blending and Balance** — Safelight's shadow/highlight ranges keep their defaults
- **Relative white balance for JPEGs** (`IncrementalTemperature`, `IncrementalTint`)
- **Masks, crop, and transform**
- **Process Version** — ignored
- **Custom Camera Models** — ignored

These presets will still import successfully — they'll just be missing those adjustments.

## Parameter Mapping Details

A preset stores each slider on the scale its slider shows, and Safelight's sliders use the same scales, so values transfer unchanged and are only clamped to Safelight's ranges:

- **Exposure** — EV, −5 to +5.
- **Temperature** — Kelvin, 2000 to 50000; **Tint** −150 to +150.
- **Tone, presence, HSL** — −100 to +100.
- **Sharpening** — amount 0 to 150; radius is clamped to Safelight's 1–3.
- **Grain size** — starts at 25.
- **Tone curves** — the preset's 0–255 points become Safelight's 0–1 points.

Contrast, Highlights, Shadows, Whites and Blacks are read only from their Process 2012 keys (`Contrast2012` and so on): the older Process 2010 Contrast (0–100, default 25) and Shadows (black clipping) mean something different, so a plain `Contrast` key is skipped. Exposure and Clarity kept their scales, so a preset without `Exposure2012` or `Clarity2012` has its older `Exposure` or `Clarity` key read instead.

White balance transfers only when the preset sets a custom one. As Shot and Auto store one photo's own white balance (an `.xmp` sidecar carries them), so importing a sidecar as a preset leaves each photo's white balance alone. Temperature and tint travel together: a temperature below 2000 K isn't a Kelvin value, so neither it nor the tint is applied.

## File Format Details

### `.xmp` (XML)

XMP settings file. Standard XML with the `crs:` namespace:

```xml
<?xml version="1.0"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description
      xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
      crs:Exposure="0.5"
      crs:Saturation="-20"
      ...
    />
  </rdf:RDF>
</x:xmpmeta>
```

### `.lrtemplate` (Lua Table)

Lightroom preset file format (legacy). Plain text holding a Lua table, with the develop settings nested in `value.settings`:

```lua
s = {
  id = "1234567890ABCDEF",
  internalName = "Preset Name",
  title = "Preset Name",
  type = "Develop",
  value = {
    settings = {
      Exposure2012 = 0.5,
      Contrast2012 = 12,
      Saturation = -20,
    },
    uuid = "1234567890ABCDEF",
  },
  version = 0,
}
```

The importer reads the file with a small scanner that matches braces and skips quoted strings, not a full Lua parser. It takes the direct entries of the `settings` table (or of the outermost table when a file has none), pairs each point curve's flat `x, y, x, y, …` list, and leaves out nested tables such as a profile's own parameters. The preset's name comes from `title`, then `internalName`, then the file name.

## Troubleshooting

### Preset imports but looks different

Safelight renders with its own pipeline, tone curves and colour spaces, so an imported preset may look slightly different from where it was made.

### Some adjustments are missing from the imported preset

Settings listed under [Unsupported Settings](#unsupported-settings) are left out on purpose. If a setting from the [Supported Settings](#supported-settings) table doesn't come across, file an issue with the preset file.

### Values differ from this table, or a black-and-white preset imports in colour

Another installed extension may also import `.xmp` presets. When two extensions read the same file type, Safelight uses the first one that finds settings in the file, so this extension's mapping may not be the one that ran, and a file this extension refuses can still be imported by the other one. Turn the other `.xmp` importer off in the Extensions window to have this extension read every `.xmp` file. `.lrtemplate` files are unaffected.

### The preset won't import

Safelight shows a notice when a file holds no develop settings it can read.

- Check that the file is a well-formed `.xmp` (XML) or `.lrtemplate` (Lua table) preset, not a different file with the same extension
- Open the file in a text editor and check that it contains develop settings such as `Exposure2012`

## Languages

From 1.2.0, on Safelight 3.2.11 or newer, the importer's name in the Presets panel's Import menu follows Safelight's language: English, French, German, Simplified Chinese and Traditional Chinese. The translations are in `locales/`, keyed by the English text. Imported presets keep the names they were saved with.

## Development

### Build

```bash
npm install
npm run build
```

Output: `dist/index.js`

### Testing

```bash
npm test
```

### Project Structure

```
src/
├── index.ts                 # Extension entry point
├── parsers/
│   ├── xmp-parser.ts       # XML DOMParser
│   ├── lrtemplate-parser.ts # Lua table scanner
│   └── parser-types.ts     # Shared interfaces
├── mappers/
│   ├── mapping-table.ts    # Scalar slider mappings
│   └── param-mapper.ts     # Conversion, plus HSL, curves, grading, vignette, grain
├── utils/
│   └── numeric.ts          # Clamp, scale, safe parsing
└── safelight.d.ts          # Safelight extension API types (copied from core)
```

### Adding New Mappings

Edit `src/mappers/mapping-table.ts`:

```typescript
{ lrKeys: ["MyNewLightroomParam"], safelightKey: "myNewSafelightField", transform: within(-100, 100) },
```

Then run `npm test` to verify.

## Licence

MIT

## Contributing

Contributions welcome. If you encounter a Lightroom preset that doesn't import correctly, please file an issue with:

1. The preset file (or a minimal example)
2. Expected vs. actual result

---

**Author**: Anthony
