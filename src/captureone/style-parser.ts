// Capture One's settings files are lists of entries, <E K="Exposure" V="0.5"/>.
// A style or preset has its own under <SL>, and its layers beside that in
// <LDS>, one <LD> each: two roots, which makes it no whole XML document.

export type SettingValues = ReadonlyMap<string, string>;

export interface CaptureOneStyle {
  name: string;
  values: SettingValues;
  /** Layers with settings of their own, which `values` leaves out. */
  layers: number;
}

const DECLARATION = /^\uFEFF?\s*<\?xml[^>]*\?>/;

/** The zero bytes the program fills the end of a photo's settings file with. */
const PADDING = /\0+\s*$/;

/** A file's elements under one root, or null when they aren't well formed. */
export function parseEntryFile(text: string): Element | null {
  const parsed = new DOMParser().parseFromString(`<file>${text.replace(PADDING, "").replace(DECLARATION, "").replace(/^\uFEFF/, "")}</file>`, "application/xml");
  return parsed.querySelector("parsererror") ? null : parsed.documentElement;
}

/** The entries anywhere in `element`, but for those of its layers. */
export function entriesIn(element: Element): Map<string, string> {
  const values = new Map<string, string>();
  for (const entry of element.querySelectorAll("E")) {
    const key = entry.getAttribute("K");
    const value = entry.getAttribute("V");
    if (key && value !== null && !entry.closest("LD")) values.set(key, value);
  }
  return values;
}

export function parseStyle(text: string, fallbackName: string): CaptureOneStyle | null {
  const file = parseEntryFile(text);
  const settings = file?.querySelector(":scope > SL");
  if (!file || !settings) return null;
  const values = entriesIn(settings);
  return {
    name: values.get("Name")?.trim() || fallbackName,
    values,
    layers: file.querySelectorAll("LD").length,
  };
}
