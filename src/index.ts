import { parseXmpPreset } from "./parsers/xmp-parser";
import { parseLrTemplatePreset } from "./parsers/lrtemplate-parser";
import { mapLightroomToDevelopParams } from "./mappers/param-mapper";
import type { PresetImporterContribution, SafelightAPI } from "./safelight";

export function activate(api: Pick<SafelightAPI, "registerPresetImporter">): void {
  const importer: PresetImporterContribution = {
    id: "lightroom-preset-importer",
    label: "Lightroom preset (.xmp, .lrtemplate)",
    extensions: [".xmp", ".lrtemplate"],
    parse: async (file: File) => {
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
    },
  };
  api.registerPresetImporter(importer);
}

export function deactivate(): void {
}
