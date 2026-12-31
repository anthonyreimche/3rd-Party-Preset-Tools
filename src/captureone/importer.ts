// A style or preset file to a Safelight preset. The Presets panel only learns
// what came across, so what didn't is told in a notice.

import type { DevelopParams, SafelightAPI } from "../safelight";
import { CONTROLS, mapSettings, type LeftOut } from "./mapping";
import { parseStyle } from "./style-parser";

type Host = Pick<SafelightAPI, "i18n" | "ui">;

interface Remainder {
  leftOut: readonly LeftOut[];
  unknown: readonly string[];
}

function named({ i18n }: Host, { leftOut, unknown }: Remainder): string[] {
  return [...leftOut.map(({ control, amount }) => (amount === undefined ? i18n.t(CONTROLS[control]) : `${i18n.t(CONTROLS[control])} ${amount}`)), ...unknown];
}

export async function importStyle(host: Host, file: File): Promise<{ name: string; params: Partial<DevelopParams> } | null> {
  const style = parseStyle(await file.text(), file.name.replace(/\.[^.]+$/, ""));
  if (!style) return null;
  const { params, leftOut, unknown } = mapSettings(style.values);
  const remainder: Remainder = { leftOut: style.layers > 0 ? [{ control: "layers", amount: style.layers }, ...leftOut] : leftOut, unknown };
  const cameWhole = leftOut.length + unknown.length + style.layers === 0;
  const controls = named(host, remainder).join(", ");
  if (Object.keys(params).length > 0) {
    if (!cameWhole) {
      const message = host.i18n.t("“{name}” came in without: {controls}. Safelight has no exact match for these.", { name: style.name, controls });
      host.ui.notify({ message, tone: "warning" });
    }
    return { name: style.name, params };
  }
  if (cameWhole) return null;
  // The Presets panel shows the reason as it is thrown.
  throw new Error(host.i18n.t("Safelight has no exact match for anything in this style: {controls}.", { controls }));
}
