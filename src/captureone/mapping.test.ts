import { describe, expect, it } from "vitest";
import { mapSettings } from "./mapping";
import { parseStyle } from "./style-parser";

const style = (entries: string, after = "") => `<?xml version="1.0"?>\n<SL Engine="1300">${entries}</SL>${after}`;
const entry = (key: string, value: string) => `<E K="${key}" V="${value}" />`;
const mapped = (values: Record<string, string>) => mapSettings(new Map(Object.entries(values)));
const LAYER = `<LDS><LD><LA>${entry("Name", "Sky")}${entry("Exposure", "-1")}</LA></LD></LDS>`;

describe("a Capture One style file", () => {
  it("gives its name and its own settings, not those of its layers", () => {
    const parsed = parseStyle(style(entry("Name", "Warm &amp; soft") + entry("Exposure", "0.5"), LAYER), "file");
    expect(parsed?.name).toBe("Warm & soft");
    expect(parsed?.values.get("Exposure")).toBe("0.5");
    expect(parsed?.layers).toBe(1);
  });

  it("is named after the file when it has no name", () => {
    expect(parseStyle(style(entry("Exposure", "0.5")), "Beach day")?.name).toBe("Beach day");
  });

  it.each([
    ["not XML", "exposure = 1"],
    ["cut short", '<?xml version="1.0"?><SL Engine="1300"><E K="Exposure" V="1"'],
    ["another kind of XML", "<x><E K='Exposure' V='1'/></x>"],
  ])("is refused when it is %s", (_what, text) => {
    expect(parseStyle(text, "file")).toBeNull();
  });

  it("may end in zero bytes, as the program's own settings files do", () => {
    expect(parseStyle(`${style(entry("Exposure", "1"))}\n\0\0\0`, "file")?.values.get("Exposure")).toBe("1");
  });

  it("may start with a byte order mark", () => {
    expect(parseStyle(`\uFEFF${style(entry("Exposure", "1"))}`, "file")?.values.get("Exposure")).toBe("1");
  });
});

describe("what comes across", () => {
  it("is exposure, in stops, within Safelight's range", () => {
    expect(mapped({ Exposure: "-1.25" }).params).toEqual({ exposure: -1.25 });
    expect(mapped({ Exposure: "7" }).params).toEqual({ exposure: 5 });
  });

  it("is the RGB, red, green and blue curves, point for point", () => {
    const straight = [{ x: 0, y: 0 }, { x: 1, y: 1 }];
    expect(mapped({ GradationCurveRed: "0,0.1;0.5,0.45;1,1" }).params).toEqual({
      toneCurve: { rgb: straight, red: [{ x: 0, y: 0.1 }, { x: 0.5, y: 0.45 }, { x: 1, y: 1 }], green: straight, blue: straight },
    });
  });

  it.each([
    ["black and white", { BwEnabled: "1" }],
    ["saturation at its end", { Saturation: "-100" }],
  ])("is a photo without colour from %s", (_what, values) => {
    expect(mapped(values)).toEqual({ params: { saturation: -100 }, leftOut: [], unknown: [] });
  });

  it("is nothing for controls that are where they start", () => {
    const neutral = {
      Exposure: "0", Contrast: "0", Saturation: "0", GradationCurve: "0,0;1,1", GradationCurveY: "0,0;1,1", Highlight: "1;1;1;1", Shadow: "0;0;0;0",
      Midtone: "0;0;0;0", TargetHighlight: "1;1;1;1", TargetShadow: "0;0;0;0", ColorBalance: "1;1;1", Vignetting: "0|1|0|1", FilmGrainAmount: "0",
      FilmGrainType: "2", BwEnabled: "0", BwRed: "30", Moire: "0;8", UsmAmount: "0", UsmRadius: "1", ColorCorrections: "1,1,1,0,0,0,127,63,119",
      Name: "x", UUID: "y", StyleSource: "Styles",
      GeometryKeystoneAmount: "100", GeometryKeystoneAspect: "0", GeometryKeystoneFocalLength: "1.1285400390625", GeometryKeystoneTiltX: "0",
      GeometryCanvasClipping: "2", CropOutsideImage: "1", Flip: "0", LensIdGuid: "E936EE15", LensRevisionIdGuid: "A44D1953", LensLccLightFalloff: "1",
    };
    expect(mapped(neutral)).toEqual({ params: {}, leftOut: [], unknown: [] });
  });
});

describe("what is left out", () => {
  it.each([
    [{ Contrast: "10" }, "contrast", 10],
    [{ Brightness: "-4.5" }, "brightness", -4.5],
    [{ Saturation: "-15" }, "saturation", -15],
    [{ HighlightRecoveryEx: "-20" }, "highlights", -20],
    [{ HighlightRecovery: "12.5" }, "highlights", 12.5],
    [{ ShadowRecovery: "8" }, "shadows", 8],
    [{ WhiteRecovery: "24" }, "whites", 24],
    [{ BlackRecovery: "30" }, "blacks", 30],
    [{ Clarity: "10" }, "clarity", 10],
    [{ DehazeAmount: "-3.668358" }, "dehaze", -3.7],
    [{ FilmGrainAmount: "25" }, "grain", 25],
    [{ GradationCurveY: "0,0;0.5,0.6;1,1" }, "lumaCurve", undefined],
    [{ GradationCurve: "0,0;oops" }, "curve", undefined],
    [{ Highlight: "1;1;1;0.93" }, "levels", undefined],
    [{ Midtone: "0;0;0;0.01" }, "levels", undefined],
    [{ ColorBalanceMidtone: "1.02;1;0.97" }, "colourBalance", undefined],
    [{ ColorCorrections: "1,1,1,0,0,0,9,9,9;1,1,1,0,-8,0,9,9,9" }, "colourEditor", undefined],
    [{ WhiteBalanceTemperature: "5600" }, "whiteBalance", undefined],
    [{ Vignetting: "-1.5|1|0|1" }, "vignette", undefined],
    [{ UsmAmount: "140" }, "sharpening", undefined],
    [{ NrAmount: "25" }, "noiseReduction", undefined],
    [{ GeometryKeystoneTiltX: "2.5" }, "perspective", undefined],
    [{ GeometryKeystoneAspect: "-4" }, "perspective", undefined],
    [{ Flip: "1" }, "rotation", undefined],
    [{ PurpleFringingAmount: "30" }, "moire", undefined],
    [{ UsmHaloControl: "20" }, "sharpening", undefined],
    [{ ColorCastCorrection: "1" }, "lens", undefined],
    [{ FilmCurve: "Auto.fcrv" }, "baseCharacteristics", undefined],
  ] as const)("%o is told as %s", (values, control, amount) => {
    expect(mapped(values)).toEqual({ params: {}, leftOut: [amount === undefined ? { control } : { control, amount }], unknown: [] });
  });

  it("is a black and white mix, but only while black and white is on", () => {
    expect(mapped({ BwEnabled: "1", BwRed: "30" }).leftOut).toEqual([{ control: "blackAndWhiteMix" }]);
  });

  it("is told once for a control several settings belong to", () => {
    expect(mapped({ ColorBalanceShadow: "0.9;1;1", ColorBalanceHighlight: "1;1;0.9" }).leftOut).toEqual([{ control: "colourBalance" }]);
  });

  it("is found whatever the case of the setting's name", () => {
    expect(mapped({ USMAmount: "140" }).leftOut).toEqual([{ control: "sharpening" }]);
  });

  it("names the settings it doesn't know", () => {
    expect(mapped({ FancyNewTool: "3", "weird key!": "1", QuietNewTool: "0" }).unknown).toEqual(["FancyNewTool"]);
  });
});
