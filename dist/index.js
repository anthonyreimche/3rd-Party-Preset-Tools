
//#region src/utils/numeric.ts
function asNumber(value) {
	if (typeof value === "number") return value;
	if (typeof value === "string") {
		const n = parseFloat(value);
		return isNaN(n) ? null : n;
	}
	return null;
}
function clamp(value, min, max) {
	return Math.max(min, Math.min(max, value));
}

//#endregion
//#region src/parsers/xmp-parser.ts
async function parseXmpPreset(file) {
	try {
		const xml = await file.text();
		const doc = new DOMParser().parseFromString(xml, "text/xml");
		if (doc.documentElement.nodeName === "parsererror" || doc.querySelector("parsererror")) {
			return null;
		}
		const descriptions = elementsByLocalName(doc, "Description").filter((desc) => desc.parentElement?.localName === "RDF");
		if (descriptions.length === 0) {
			return null;
		}
		const settings = {};
		for (const desc of descriptions) {
			for (const attr of Array.from(desc.attributes)) {
				if (isCrsQualifiedName(attr.name)) {
					settings[localPart(attr.name)] = parseXmlValue(attr.value);
				}
			}
			for (const child of Array.from(desc.children)) {
				if (!isCrsQualifiedName(child.nodeName)) continue;
				if (child.children.length === 0) {
					const text = child.textContent?.trim();
					if (text) {
						settings[localPart(child.nodeName)] = parseXmlValue(text);
					}
					continue;
				}
				const points = readPointSeq(child);
				if (points) {
					settings[localPart(child.nodeName)] = points;
				}
			}
		}
		if (Object.keys(settings).length === 0) {
			return null;
		}
		const name = extractPresetName(doc, file.name);
		return {
			name,
			settings
		};
	} catch {
		return null;
	}
}
function parseXmlValue(str) {
	if (/^true$/i.test(str)) return true;
	if (/^false$/i.test(str)) return false;
	const num = asNumber(str);
	return num !== null ? num : str;
}
function readPointSeq(el) {
	const seq = elementsByLocalName(el, "Seq")[0];
	if (!seq) return null;
	const points = [];
	for (const li of elementsByLocalName(seq, "li")) {
		const match = li.textContent?.match(/^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/);
		if (!match) return null;
		points.push([parseFloat(match[1]), parseFloat(match[2])]);
	}
	return points.length > 0 ? points : null;
}
function extractPresetName(doc, fileName) {
	const nameEl = elementsByLocalName(doc, "Name")[0];
	if (nameEl) {
		const li = elementsByLocalName(nameEl, "li")[0];
		const text = (li ?? nameEl).textContent?.trim();
		if (text) {
			return text;
		}
	}
	for (const desc of elementsByLocalName(doc, "Description")) {
		const about = attributeByLocalName(desc, "about");
		if (about) {
			return about;
		}
	}
	return fileName.replace(/\.xmp$/i, "");
}
function elementsByLocalName(root, localName) {
	return Array.from(root.getElementsByTagName("*")).filter((el) => el.localName === localName);
}
function isCrsQualifiedName(qualifiedName) {
	return qualifiedName.startsWith("crs:");
}
function localPart(qualifiedName) {
	const i = qualifiedName.indexOf(":");
	return i >= 0 ? qualifiedName.slice(i + 1) : qualifiedName;
}
function attributeByLocalName(el, localName) {
	for (const attr of Array.from(el.attributes)) {
		if (attr.localName === localName && attr.value) {
			return attr.value;
		}
	}
	return null;
}

//#endregion
//#region src/parsers/lrtemplate-parser.ts
async function parseLrTemplatePreset(file) {
	try {
		const text = await file.text();
		const name = displayText(extractLuaString(text, "title")) || extractLuaString(text, "internalName") || file.name.replace(/\.[^.]+$/, "");
		const settings = extractLuaTable(text);
		if (!settings || Object.keys(settings).length === 0) {
			return null;
		}
		return {
			name,
			settings
		};
	} catch {
		return null;
	}
}
function displayText(value) {
	if (value === null || !value.startsWith("$$$/")) return value;
	const eq = value.indexOf("=");
	return eq < 0 ? null : value.slice(eq + 1).trim() || null;
}
function extractLuaString(text, key) {
	const match = new RegExp(`\\b${key}\\s*=\\s*(?:(?:LOC|ZSTR)\\s*\\(?\\s*)?(?=["'])`, "i").exec(text);
	if (!match) return null;
	const start = match.index + match[0].length;
	const end = skipString(text, start);
	if (end - start < 2 || text[end - 1] !== text[start]) return null;
	return unescapeLua(text.slice(start + 1, end - 1)) || null;
}
const LUA_ESCAPES = {
	n: "\n",
	r: "\r",
	t: "	"
};
function unescapeLua(body) {
	return body.replace(/\\(\d{1,3}|[\s\S])/g, (_, c) => /^\d/.test(c) ? String.fromCharCode(Number(c)) : LUA_ESCAPES[c] ?? c);
}
function extractLuaTable(text) {
	const result = {};
	for (const [key, value] of tableEntries(settingsBody(text))) {
		if (key in result) continue;
		const parsed = typeof value === "string" ? luaScalar(value) : pointList(value.table);
		if (parsed !== undefined) result[key] = parsed;
	}
	return result;
}
function settingsBody(text) {
	const settings = /\bsettings\s*=\s*\{/.exec(text);
	const open = settings ? settings.index + settings[0].length - 1 : text.indexOf("{");
	return open < 0 ? "" : text.slice(open + 1, matchingBrace(text, open));
}
function skipString(text, start) {
	const quote = text[start];
	for (let i = start + 1; i < text.length; i++) {
		if (text[i] === "\\") i++;
else if (text[i] === quote) return i + 1;
	}
	return text.length;
}
function matchingBrace(text, open) {
	let depth = 0;
	for (let i = open; i < text.length;) {
		const c = text[i];
		if (c === "\"" || c === "'") {
			i = skipString(text, i);
			continue;
		}
		if (c === "{") depth++;
else if (c === "}" && --depth === 0) return i;
		i++;
	}
	return text.length;
}
function tableEntries(body) {
	const entries = [];
	const keyPattern = /\s*(?:(\w+)\s*=\s*)?/y;
	let i = 0;
	while (i < body.length) {
		keyPattern.lastIndex = i;
		const key = keyPattern.exec(body)?.[1];
		i = keyPattern.lastIndex;
		if (i >= body.length) break;
		let value;
		if (body[i] === "{") {
			const close = matchingBrace(body, i);
			value = { table: body.slice(i + 1, close) };
			i = close + 1;
		} else {
			let end = i;
			while (end < body.length && body[end] !== "," && body[end] !== ";") {
				end = body[end] === "\"" || body[end] === "'" ? skipString(body, end) : end + 1;
			}
			value = body.slice(i, end).trim();
			i = end;
		}
		if (key) entries.push([key, value]);
		while (i < body.length && /[\s,;]/.test(body[i])) i++;
	}
	return entries;
}
function luaScalar(raw) {
	if (/^(["'])[\s\S]*\1$/.test(raw)) return unescapeLua(raw.slice(1, -1));
	if (raw === "true" || raw === "false") return raw === "true";
	if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) return parseFloat(raw);
	return undefined;
}
function pointList(body) {
	const numbers = body.split(",").map((item) => item.trim()).filter((item) => item !== "").map(Number);
	if (numbers.length === 0 || numbers.length % 2 !== 0 || !numbers.every(Number.isFinite)) {
		return undefined;
	}
	const points = [];
	for (let i = 0; i < numbers.length; i += 2) {
		points.push([numbers[i], numbers[i + 1]]);
	}
	return points;
}

//#endregion
//#region src/mappers/mapping-table.ts
function within(min, max) {
	return (value) => {
		const n = asNumber(value);
		return n === null ? null : clamp(n, min, max);
	};
}
const SLIDER = within(-100, 100);
const AMOUNT = within(0, 100);
function kelvin(value) {
	const n = asNumber(value);
	return n === null || n < 2000 ? null : Math.min(n, 50000);
}
const MAPPING_TABLE = [{
	lrKeys: ["Exposure2012", "Exposure"],
	safelightKey: "exposure",
	transform: within(-5, 5)
}, {
	lrKeys: ["Contrast2012"],
	safelightKey: "contrast",
	transform: SLIDER
}, {
	lrKeys: ["Highlights2012"],
	safelightKey: "highlights",
	transform: SLIDER
}, {
	lrKeys: ["Shadows2012"],
	safelightKey: "shadows",
	transform: SLIDER
}, {
	lrKeys: ["Whites2012"],
	safelightKey: "whites",
	transform: SLIDER
}, {
	lrKeys: ["Blacks2012"],
	safelightKey: "blacks",
	transform: SLIDER
}, {
	lrKeys: ["Texture"],
	safelightKey: "texture",
	transform: SLIDER
}, {
	lrKeys: ["Clarity2012", "Clarity"],
	safelightKey: "clarity",
	transform: SLIDER
}, {
	lrKeys: ["Dehaze"],
	safelightKey: "dehaze",
	transform: SLIDER
}, {
	lrKeys: ["Vibrance"],
	safelightKey: "vibrance",
	transform: SLIDER
}, {
	lrKeys: ["Saturation"],
	safelightKey: "saturation",
	transform: SLIDER
}, {
	lrKeys: ["Temperature"],
	safelightKey: "temperature",
	transform: kelvin
}, {
	lrKeys: ["Tint"],
	safelightKey: "tint",
	transform: within(-150, 150)
}, {
	lrKeys: ["Sharpness"],
	safelightKey: "sharpening",
	transform: within(0, 150)
}, {
	lrKeys: ["SharpenRadius"],
	safelightKey: "sharpenRadius",
	transform: within(1, 3)
}, {
	lrKeys: ["SharpenDetail"],
	safelightKey: "sharpenDetail",
	transform: AMOUNT
}, {
	lrKeys: ["SharpenEdgeMasking"],
	safelightKey: "sharpenMasking",
	transform: AMOUNT
}, {
	lrKeys: ["LuminanceSmoothing"],
	safelightKey: "luminanceNR",
	transform: AMOUNT
}, {
	lrKeys: ["LuminanceNoiseReductionDetail"],
	safelightKey: "luminanceNRDetail",
	transform: AMOUNT
}, {
	lrKeys: ["LuminanceNoiseReductionContrast"],
	safelightKey: "luminanceNRContrast",
	transform: AMOUNT
}, {
	lrKeys: ["ColorNoiseReduction"],
	safelightKey: "colorNR",
	transform: AMOUNT
}, {
	lrKeys: ["ColorNoiseReductionDetail"],
	safelightKey: "colorNRDetail",
	transform: AMOUNT
}, {
	lrKeys: ["ColorNoiseReductionSmoothness"],
	safelightKey: "colorNRSmoothness",
	transform: AMOUNT
},];

//#endregion
//#region src/mappers/param-mapper.ts
async function mapLightroomToDevelopParams(lrPreset) {
	const params = {};
	const lr = lrPreset.settings;
	for (const mapping of MAPPING_TABLE) {
		const lrKey = mapping.lrKeys.find((k) => (k in lr));
		if (!lrKey) continue;
		const value = mapping.transform(lr[lrKey]);
		if (value !== null) params[mapping.safelightKey] = value;
	}
	if ("WhiteBalance" in lr && lr.WhiteBalance !== "Custom") {
		delete params.temperature;
		delete params.tint;
	}
	if ("Temperature" in lr && params.temperature === undefined) delete params.tint;
	mapHSLAdjustments(params, lr);
	mapToneCurves(params, lr);
	mapColorGrading(params, lr);
	mapVignetteParams(params, lr);
	mapGrainParams(params, lr);
	if (lr.ConvertToGrayscale === true) params.saturation = -100;
	return {
		name: lrPreset.name,
		params
	};
}
function readNumber(lr, key, min, max) {
	const n = asNumber(lr[key]);
	return n === null ? null : clamp(n, min, max);
}
const HSL_CHANNELS = [{
	lr: "Red",
	key: "red"
}, {
	lr: "Orange",
	key: "orange"
}, {
	lr: "Yellow",
	key: "yellow"
}, {
	lr: "Green",
	key: "green"
}, {
	lr: "Aqua",
	key: "aqua"
}, {
	lr: "Blue",
	key: "blue"
}, {
	lr: "Purple",
	key: "purple"
}, {
	lr: "Magenta",
	key: "magenta"
},];
const zeroHSL = () => ({
	red: 0,
	orange: 0,
	yellow: 0,
	green: 0,
	aqua: 0,
	blue: 0,
	purple: 0,
	magenta: 0
});
function mapHSLAdjustments(params, lr) {
	const bands = {
		hue: "HueAdjustment",
		saturation: "SaturationAdjustment",
		luminance: "LuminanceAdjustment"
	};
	const hsl = {
		hue: zeroHSL(),
		saturation: zeroHSL(),
		luminance: zeroHSL()
	};
	let touched = false;
	for (const [band, prefix] of Object.entries(bands)) {
		for (const { lr: channel, key } of HSL_CHANNELS) {
			const n = readNumber(lr, `${prefix}${channel}`, -100, 100);
			if (n === null) continue;
			hsl[band][key] = n;
			touched = true;
		}
	}
	if (touched) params.hsl = hsl;
}
const IDENTITY_CURVE = [{
	x: 0,
	y: 0
}, {
	x: 1,
	y: 1
},];
function readCurve(lr, key) {
	const raw = lr[key];
	if (!Array.isArray(raw)) return null;
	const points = [];
	for (const pair of raw) {
		if (!Array.isArray(pair) || pair.length !== 2) return null;
		const [x, y] = pair.map(asNumber);
		if (x === null || y === null) return null;
		points.push({
			x: clamp(x / 255, 0, 1),
			y: clamp(y / 255, 0, 1)
		});
	}
	return points.length >= 2 ? points : null;
}
function mapToneCurves(params, lr) {
	const curves = {
		rgb: readCurve(lr, "ToneCurvePV2012"),
		red: readCurve(lr, "ToneCurvePV2012Red"),
		green: readCurve(lr, "ToneCurvePV2012Green"),
		blue: readCurve(lr, "ToneCurvePV2012Blue")
	};
	if (!Object.values(curves).some(Boolean)) return;
	params.toneCurve = {
		rgb: curves.rgb ?? IDENTITY_CURVE,
		red: curves.red ?? IDENTITY_CURVE,
		green: curves.green ?? IDENTITY_CURVE,
		blue: curves.blue ?? IDENTITY_CURVE
	};
}
function readGradeRange(lr, range, splitToning) {
	const fallback = (key) => splitToning ? `SplitToning${splitToning}${key}` : null;
	const pick = (gradeKey, splitKey, min, max) => readNumber(lr, gradeKey, min, max) ?? (splitKey ? readNumber(lr, splitKey, min, max) : null);
	const hue = pick(`ColorGrade${range}Hue`, fallback("Hue"), 0, 360);
	const sat = pick(`ColorGrade${range}Sat`, fallback("Saturation"), 0, 100);
	const luma = readNumber(lr, `ColorGrade${range}Lum`, -100, 100);
	if (hue === null && sat === null && luma === null) return null;
	return {
		hue: hue ?? 0,
		sat: sat ?? 0,
		luma: luma ?? 0
	};
}
function mapColorGrading(params, lr) {
	const shadows = readGradeRange(lr, "Shadow", "Shadow");
	const midtones = readGradeRange(lr, "Midtone");
	const highlights = readGradeRange(lr, "Highlight", "Highlight");
	const global = readGradeRange(lr, "Global");
	if (!shadows && !midtones && !highlights && !global) return;
	const neutral = {
		hue: 0,
		sat: 0,
		luma: 0
	};
	params.colorGrading = {
		shadows: shadows ?? neutral,
		midtones: midtones ?? neutral,
		highlights: highlights ?? neutral,
		global: global ?? neutral,
		shadowRange: 50,
		highlightRange: 50
	};
}
function mapVignetteParams(params, lr) {
	const amount = readNumber(lr, "PostCropVignetteAmount", -100, 100);
	const midpoint = readNumber(lr, "PostCropVignetteMidpoint", 0, 100);
	const roundness = readNumber(lr, "PostCropVignetteRoundness", -100, 100);
	const feather = readNumber(lr, "PostCropVignetteFeather", 0, 100);
	const highlights = readNumber(lr, "PostCropVignetteHighlightContrast", 0, 100);
	if ([amount, midpoint, roundness, feather, highlights].every((v) => v === null)) return;
	params.vignette = {
		amount: amount ?? 0,
		midpoint: midpoint ?? 50,
		roundness: roundness ?? 0,
		feather: feather ?? 50,
		highlights: highlights ?? 0
	};
}
function mapGrainParams(params, lr) {
	const amount = readNumber(lr, "GrainAmount", 0, 100);
	const size = readNumber(lr, "GrainSize", 25, 100);
	const roughness = readNumber(lr, "GrainFrequency", 0, 100);
	if (amount === null && size === null && roughness === null) return;
	params.grain = {
		amount: amount ?? 0,
		size: size ?? 25,
		roughness: roughness ?? 50,
		color: 0
	};
}

//#endregion
//#region src/captureone/mapping.ts
const CONTROLS = {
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
	rotation: "Rotation"
};
const numbersIn = (value) => value.split(/[;|,]/).map(Number);
const isNot = (neutral) => (value) => numbersIn(value).some((n) => n !== neutral);
const firstIsNot = (neutral) => (value) => numbersIn(value)[0] !== neutral;
const isFilled = (value) => value !== "";
const colourRangeMoves = (value) => value.split(";").some((range) => range.split(",").slice(3, 6).some((n) => Number(n) !== 0));
const CURVE_POINTS = /^\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*$/i;
function curveOf(value) {
	const points = value.split(";").map((pair) => {
		const [, x, y] = CURVE_POINTS.exec(pair) ?? [];
		return {
			x: Number(x),
			y: Number(y)
		};
	});
	const readable = points.length >= 2 && points.every(({ x, y }, i) => Number.isFinite(x) && Number.isFinite(y) && (i === 0 || x > points[i - 1].x));
	return readable ? points.map(({ x, y }) => ({
		x: clamp(x, 0, 1),
		y: clamp(y, 0, 1)
	})) : null;
}
const isStraight = (points) => points[0].x === 0 && points[points.length - 1].x === 1 && points.every(({ x, y }) => x === y);
const curveBends = (value) => {
	if (value === "") return false;
	const points = curveOf(value);
	return points === null || !isStraight(points);
};
const slider = (control, ...keys) => ({
	keys,
	control,
	inUse: isNot(0),
	slider: true
});
const group = (control, inUse, ...keys) => ({
	keys,
	control,
	inUse
});
const RULES = [group("whiteBalance", isFilled, "WhiteBalance", "WhiteBalanceTemperature", "WhiteBalanceTint"), group("baseCharacteristics", isFilled, "FilmCurve", "ICCProfile"), group("lumaCurve", curveBends, "GradationCurveY"), group("levels", isNot(1), "Highlight", "TargetHighlight"), group("levels", isNot(0), "Shadow", "TargetShadow", "Midtone"), slider("contrast", "Contrast"), slider("brightness", "Brightness"), slider("highlights", "HighlightRecovery", "HighlightRecoveryEx"), slider("shadows", "ShadowRecovery"), slider("whites", "WhiteRecovery"), slider("blacks", "BlackRecovery"), slider("clarity", "Clarity"), slider("structure", "ClarityStructure"), slider("dehaze", "DehazeAmount"), group("colourBalance", isNot(1), "ColorBalance", "ColorBalanceShadow", "ColorBalanceMidtone", "ColorBalanceHighlight"), group("colourEditor", colourRangeMoves, "ColorCorrections"), group("splitTones", isNot(0), "BwLightSaturation", "BwDarkSaturation"), group("vignette", firstIsNot(0), "Vignetting"), slider("grain", "FilmGrainAmount"), group("sharpening", isNot(0), "UsmAmount", "UsmHaloControl"), group("noiseReduction", isNot(0), "NrAmount", "CnrAmount", "BrAmount", "CleanLongExposureAmount"), group("moire", firstIsNot(0), "Moire", "PurpleFringing", "PurpleFringingAmount"), group("lens", isNot(0), "ChromaticAberEnabled", "LensShift", "LensTilt", "LensLCCDustRemovalEnabled", "LensLccLightFalloffAmount", "ColorCastCorrection"), group("perspective", isNot(0), "GeometryKeystoneTiltX", "GeometryKeystoneTiltY", "GeometryKeystoneAspect"), group("crop", isNot(0), "Crop"), group("rotation", isNot(0), "Rotation", "Flip"),];
const RULE_OF = new Map(RULES.flatMap((rule) => rule.keys.map((key) => [key.toLowerCase(), rule])));
const CURVES = [["gradationcurve", "rgb"], ["gradationcurvered", "red"], ["gradationcurvegreen", "green"], ["gradationcurveblue", "blue"],];
const MIX = ["bwred", "bwyellow", "bwgreen", "bwcyan", "bwblue", "bwmagenta"];
const NOTHING_LOST = new Set(["name", "uuid", "stylesource", "exposure", "saturation", "bwenabled", "bwlighthue", "bwdarkhue", "claritymethod", "dehazecolor", "enabled", "cropoutsideimage", "filmgraintype", "filmgraingranularity", "filmgraindensity", "geometrycanvasclipping", "geometrykeystoneamount", "geometrykeystonefocallength", "noisedetailsamount", "targetenable", "usmmethod", "usmradius", "usmthreshold", "lensaperture", "lenschromafringing", "lensfocallength", "lensgeoabr", "lensid", "lensidguid", "lensrevisionidguid", "lenslcclightfalloff", "lenslightfalloff", "lensopticcenter", "lensopticcenterenabled", "lensradialblur", "lensshiftdirection", "lensshiftxy", "lenstiltdirection", ...CURVES.map(([key]) => key), ...MIX,]);
const PERSPECTIVE = /^(keystone|perspective)/;
const SETTING_NAME = /^[A-Z][A-Za-z0-9_]{1,40}$/;
const EMPTY = /^(0(\.0*)?|)$/;
const tenths = (n) => Math.round(n * 10) / 10;
const straight = () => [{
	x: 0,
	y: 0
}, {
	x: 1,
	y: 1
},];
function mapSettings(values) {
	const byKey = new Map([...values].map(([key, value]) => [key.toLowerCase(), value]));
	const params = {};
	const leftOut = new Map();
	const unknown = [];
	const leave = (control, amount) => {
		if (!leftOut.has(control)) leftOut.set(control, amount === undefined || !Number.isFinite(amount) ? { control } : {
			control,
			amount: tenths(amount)
		});
	};
	const numberAt = (key) => {
		const n = Number.parseFloat(byKey.get(key) ?? "0");
		return Number.isFinite(n) ? n : 0;
	};
	const exposure = Math.round(numberAt("exposure") * 100) / 100;
	if (exposure !== 0) params.exposure = clamp(exposure, -5, 5);
	const saturation = numberAt("saturation");
	const isBlackAndWhite = numberAt("bwenabled") !== 0;
	if (isBlackAndWhite || saturation <= -100) params.saturation = -100;
else if (saturation !== 0) leave("saturation", saturation);
	if (isBlackAndWhite && MIX.some((key) => numberAt(key) !== 0)) leave("blackAndWhiteMix");
	const curves = {
		rgb: straight(),
		red: straight(),
		green: straight(),
		blue: straight()
	};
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
	const inOrder = Object.keys(CONTROLS).flatMap((control) => leftOut.get(control) ?? []);
	return {
		params,
		leftOut: inOrder,
		unknown
	};
}

//#endregion
//#region src/captureone/style-parser.ts
const DECLARATION = /^\uFEFF?\s*<\?xml[^>]*\?>/;
const PADDING = /\0+\s*$/;
function parseEntryFile(text) {
	const parsed = new DOMParser().parseFromString(`<file>${text.replace(PADDING, "").replace(DECLARATION, "").replace(/^\uFEFF/, "")}</file>`, "application/xml");
	return parsed.querySelector("parsererror") ? null : parsed.documentElement;
}
function entriesIn(element) {
	const values = new Map();
	for (const entry of element.querySelectorAll("E")) {
		const key = entry.getAttribute("K");
		const value = entry.getAttribute("V");
		if (key && value !== null && !entry.closest("LD")) values.set(key, value);
	}
	return values;
}
function parseStyle(text, fallbackName) {
	const file = parseEntryFile(text);
	const settings = file?.querySelector(":scope > SL");
	if (!file || !settings) return null;
	const values = entriesIn(settings);
	return {
		name: values.get("Name")?.trim() || fallbackName,
		values,
		layers: file.querySelectorAll("LD").length
	};
}

//#endregion
//#region src/captureone/importer.ts
function named({ i18n }, { leftOut, unknown }) {
	return [...leftOut.map(({ control, amount }) => amount === undefined ? i18n.t(CONTROLS[control]) : `${i18n.t(CONTROLS[control])} ${amount}`), ...unknown];
}
async function importStyle(host, file) {
	const style = parseStyle(await file.text(), file.name.replace(/\.[^.]+$/, ""));
	if (!style) return null;
	const { params, leftOut, unknown } = mapSettings(style.values);
	const remainder = {
		leftOut: style.layers > 0 ? [{
			control: "layers",
			amount: style.layers
		}, ...leftOut] : leftOut,
		unknown
	};
	const cameWhole = leftOut.length + unknown.length + style.layers === 0;
	const controls = named(host, remainder).join(", ");
	if (Object.keys(params).length > 0) {
		if (!cameWhole) {
			const message = host.i18n.t("“{name}” came in without: {controls}. Safelight has no exact match for these.", {
				name: style.name,
				controls
			});
			host.ui.notify({
				message,
				tone: "warning"
			});
		}
		return {
			name: style.name,
			params
		};
	}
	if (cameWhole) return null;
	throw new Error(host.i18n.t("Safelight has no exact match for anything in this style: {controls}.", { controls }));
}

//#endregion
//#region src/index.ts
function activate(api) {
	const importer = {
		id: "lightroom-preset-importer",
		label: "Lightroom preset (.xmp, .lrtemplate)",
		extensions: [".xmp", ".lrtemplate"],
		parse: async (file) => {
			const lower = file.name.toLowerCase();
			if (lower.endsWith(".xmp")) {
				const lrPreset = await parseXmpPreset(file);
				if (!lrPreset) return null;
				return await mapLightroomToDevelopParams(lrPreset);
			}
			if (lower.endsWith(".lrtemplate")) {
				const lrPreset = await parseLrTemplatePreset(file);
				if (!lrPreset) return null;
				return await mapLightroomToDevelopParams(lrPreset);
			}
			return null;
		}
	};
	api.registerPresetImporter(importer);
	api.registerPresetImporter({
		id: "capture-one-style-importer",
		label: "Capture One style (.costyle, .copreset)",
		extensions: [".costyle", ".copreset"],
		parse: (file) => importStyle(api, file)
	});
}
function deactivate() {}

//#endregion
export { activate, deactivate };