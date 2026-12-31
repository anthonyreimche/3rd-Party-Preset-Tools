// What a Capture One setting is in Safelight. Its maker publishes neither the
// format nor what a slider's number does to the photo, so a setting comes
// across only where its unit settles that: stops, a curve's points, and no
// colour at all. Every other control that is in use is named instead.

import type { CurvePoint, DevelopParams, ToneCurves } from "../safelight";
import { clamp } from "../utils/numeric";
import type { SettingValues } from "./style-parser";

/** The controls that can be left out, by the name people know them by. */
export const CONTROLS = {
  layers: "Layers",
  whiteBalance: "White balance",
  baseCharacteristics: "Base curve and camera profile",
  curve: "Curves that couldn't be read",
  lumaCurve: "Luma curve",
  levels: "Levels",
  contrast: "Contrast",
  brightness: "Brightness",
  saturation: "Saturation",
  highlights: "Highlights",
  shadows: "Shadows",
  whites: "Whites",
  blacks: "Blacks",
  clarity: "Clarity",
  structure: "Structure",
  dehaze: "Dehaze",
  colourBalance: "Colour balance",
  colourEditor: "Colour editor",
  blackAndWhiteMix: "Black and white mix",
  splitTones: "Split tones",
  vignette: "Vignette",
  grain: "Film grain",
  sharpening: "Sharpening",
  noiseReduction: "Noise reduction",
  moire: "Moiré and purple fringing",
  lens: "Lens corrections",
  perspective: "Perspective corrections",
  crop: "Crop",
  rotation: "Rotation",
} as const;
export type Control = keyof typeof CONTROLS;

export interface LeftOut {
  control: Control;
  /** What a control of one slider is set to. */
  amount?: number;
}

export interface MappedSettings {
  params: Partial<DevelopParams>;
  leftOut: LeftOut[];
  /** Settings in use that this doesn't know, by name. */
  unknown: string[];
}

type InUse = (value: string) => boolean;

const numbersIn = (value: string) => value.split(/[;|,]/).map(Number);
const isNot = (neutral: number): InUse => (value) => numbersIn(value).some((n) => n !== neutral);
const firstIsNot = (neutral: number): InUse => (value) => numbersIn(value)[0] !== neutral;
const isFilled: InUse = (value) => value !== "";

/** Each range of the colour editor: two switches and a third, then its hue,
 *  saturation and lightness, then which colours it takes in. */
const colourRangeMoves: InUse = (value) => value.split(";").some((range) => range.split(",").slice(3, 6).some((n) => Number(n) !== 0));

const CURVE_POINTS = /^\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*$/i;

function curveOf(value: string): CurvePoint[] | null {
  const points = value.split(";").map((pair) => {
    const [, x, y] = CURVE_POINTS.exec(pair) ?? [];
    return { x: Number(x), y: Number(y) };
  });
  const readable = points.length >= 2 && points.every(({ x, y }, i) => Number.isFinite(x) && Number.isFinite(y) && (i === 0 || x > points[i - 1].x));
  return readable ? points.map(({ x, y }) => ({ x: clamp(x, 0, 1), y: clamp(y, 0, 1) })) : null;
}

const isStraight = (points: readonly CurvePoint[]) => points[0].x === 0 && points[points.length - 1].x === 1 && points.every(({ x, y }) => x === y);

const curveBends: InUse = (value) => {
  if (value === "") return false;
  const points = curveOf(value);
  return points === null || !isStraight(points);
};

interface Rule {
  keys: string[];
  control: Control;
  inUse: InUse;
  /** The control is this one slider. */
  slider?: true;
}

const slider = (control: Control, ...keys: string[]): Rule => ({ keys, control, inUse: isNot(0), slider: true });
const group = (control: Control, inUse: InUse, ...keys: string[]): Rule => ({ keys, control, inUse });

const RULES: readonly Rule[] = [
  group("whiteBalance", isFilled, "WhiteBalance", "WhiteBalanceTemperature", "WhiteBalanceTint"),
  group("baseCharacteristics", isFilled, "FilmCurve", "ICCProfile"),
  group("lumaCurve", curveBends, "GradationCurveY"),
  group("levels", isNot(1), "Highlight", "TargetHighlight"),
  group("levels", isNot(0), "Shadow", "TargetShadow", "Midtone"),
  slider("contrast", "Contrast"),
  slider("brightness", "Brightness"),
  slider("highlights", "HighlightRecovery", "HighlightRecoveryEx"),
  slider("shadows", "ShadowRecovery"),
  slider("whites", "WhiteRecovery"),
  slider("blacks", "BlackRecovery"),
  slider("clarity", "Clarity"),
  slider("structure", "ClarityStructure"),
  slider("dehaze", "DehazeAmount"),
  group("colourBalance", isNot(1), "ColorBalance", "ColorBalanceShadow", "ColorBalanceMidtone", "ColorBalanceHighlight"),
  group("colourEditor", colourRangeMoves, "ColorCorrections"),
  group("splitTones", isNot(0), "BwLightSaturation", "BwDarkSaturation"),
  group("vignette", firstIsNot(0), "Vignetting"),
  slider("grain", "FilmGrainAmount"),
  group("sharpening", isNot(0), "UsmAmount", "UsmHaloControl"),
  group("noiseReduction", isNot(0), "NrAmount", "CnrAmount", "BrAmount", "CleanLongExposureAmount"),
  group("moire", firstIsNot(0), "Moire", "PurpleFringing", "PurpleFringingAmount"),
  group("lens", isNot(0), "ChromaticAberEnabled", "LensShift", "LensTilt", "LensLCCDustRemovalEnabled", "LensLccLightFalloffAmount", "ColorCastCorrection"),
  group("perspective", isNot(0), "GeometryKeystoneTiltX", "GeometryKeystoneTiltY", "GeometryKeystoneAspect"),
  group("crop", isNot(0), "Crop"),
  group("rotation", isNot(0), "Rotation", "Flip"),
];

const RULE_OF = new Map(RULES.flatMap((rule) => rule.keys.map((key) => [key.toLowerCase(), rule] as const)));

const CURVES: readonly [string, keyof ToneCurves][] = [
  ["gradationcurve", "rgb"],
  ["gradationcurvered", "red"],
  ["gradationcurvegreen", "green"],
  ["gradationcurveblue", "blue"],
];
const MIX = ["bwred", "bwyellow", "bwgreen", "bwcyan", "bwblue", "bwmagenta"];

/** Settings that name the file, say how another works, or describe the lens. */
const NOTHING_LOST = new Set([
  "name", "uuid", "stylesource", "exposure", "saturation", "bwenabled", "bwlighthue", "bwdarkhue", "claritymethod", "dehazecolor", "enabled",
  "cropoutsideimage", "filmgraintype", "filmgraingranularity", "filmgraindensity", "geometrycanvasclipping", "geometrykeystoneamount",
  "geometrykeystonefocallength", "noisedetailsamount", "targetenable", "usmmethod", "usmradius", "usmthreshold", "lensaperture",
  "lenschromafringing", "lensfocallength", "lensgeoabr", "lensid", "lensidguid", "lensrevisionidguid", "lenslcclightfalloff", "lenslightfalloff",
  "lensopticcenter", "lensopticcenterenabled", "lensradialblur", "lensshiftdirection", "lensshiftxy", "lenstiltdirection",
  ...CURVES.map(([key]) => key), ...MIX,

]);
const PERSPECTIVE = /^(keystone|perspective)/;
const SETTING_NAME = /^[A-Z][A-Za-z0-9_]{1,40}$/;
const EMPTY = /^(0(\.0*)?|)$/;

const tenths = (n: number) => Math.round(n * 10) / 10;

const straight = (): CurvePoint[] => [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

export function mapSettings(values: SettingValues): MappedSettings {
  const byKey = new Map([...values].map(([key, value]) => [key.toLowerCase(), value]));
  const params: Partial<DevelopParams> = {};
  const leftOut = new Map<Control, LeftOut>();
  const unknown: string[] = [];
  const leave = (control: Control, amount?: number) => {
    if (!leftOut.has(control)) leftOut.set(control, amount === undefined || !Number.isFinite(amount) ? { control } : { control, amount: tenths(amount) });
  };
  const numberAt = (key: string) => {
    const n = Number.parseFloat(byKey.get(key) ?? "0");
    return Number.isFinite(n) ? n : 0;
  };

  // Written as a 32-bit number: 0.35 reads 0.349999994039536.
  const exposure = Math.round(numberAt("exposure") * 100) / 100;
  if (exposure !== 0) params.exposure = clamp(exposure, -5, 5);

  const saturation = numberAt("saturation");
  const isBlackAndWhite = numberAt("bwenabled") !== 0;
  if (isBlackAndWhite || saturation <= -100) params.saturation = -100;
  else if (saturation !== 0) leave("saturation", saturation);
  if (isBlackAndWhite && MIX.some((key) => numberAt(key) !== 0)) leave("blackAndWhiteMix");

  const curves: ToneCurves = { rgb: straight(), red: straight(), green: straight(), blue: straight() };
  for (const [key, channel] of CURVES) {
    const value = byKey.get(key);
    if (value === undefined || !curveBends(value)) continue;
    const points = curveOf(value);
    if (!points) {
      leave("curve");
      continue;
    }
    curves[channel] = points;
    params.toneCurve = curves;
  }

  for (const [name, value] of values) {
    const key = name.toLowerCase();
    const rule = RULE_OF.get(key);
    if (rule) {
      if (rule.inUse(value)) leave(rule.control, rule.slider && Number(value));
    } else if (PERSPECTIVE.test(key)) {
      if (!EMPTY.test(value)) leave("perspective");
    } else if (!NOTHING_LOST.has(key) && SETTING_NAME.test(name) && !EMPTY.test(value)) unknown.push(name);
  }

  const inOrder = (Object.keys(CONTROLS) as Control[]).flatMap((control) => leftOut.get(control) ?? []);
  return { params, leftOut: inOrder, unknown };
}
